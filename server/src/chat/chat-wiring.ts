/*
 * chat-wiring.ts — builds the chat engine from the server's singletons and
 * mounts it (FR-01.86, E-5, E-8, E-12). index.ts makes ONE call to `wireChat`.
 *
 * Order matters: it runs BEFORE the external routes are built, so the gate
 * composition is in place when `wireAssistantStart` installs its own create gate
 * (that call is composed with the chat verdict, not the other way round).
 */
import type { Hono } from "hono";
import type { UpgradeWebSocket } from "hono/ws";
import path from "node:path";

import type { ServerConfig } from "../config.js";
import type { ProjectManager } from "../core/project-manager.js";
import type { SdkSessionsStore } from "../core/sdk-sessions-store.js";
import type { SessionWatcher } from "../core/session-watcher.js";
import { classifyAssistantTask } from "../external/assistant-start/assistant-task.js";
import { saveThreadId } from "./chat-thread-id.js";
import { markTaskLaunched } from "../external/launch/launch-mark.js";
import { checkFolderTrust } from "../external/assistant-start/folder-trust.js";
import { createOperatorRouteGuard, sharedOperatorRouteAudit } from "../lib/operator-route-guard.js";
import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { PASTES_DIR } from "../terminal/image-paste.js";
import { centralRootForTask } from "../terminal/data-target.js";
import { centralPicturesDir, removeTask } from "./chat-pictures.js";
import { composeChatGate } from "../terminal/pty-gate-compose.js";
import type { PtyManager } from "../terminal/pty-manager.js";
import type { GlobalSettings } from "../types/settings.js";
import { chatDefaults } from "./chat-defaults.js";
import { buildChatEnv, toSpawnEnv } from "./chat-env.js";
import { chooseCli } from "./chat-cli.js";
import { realCwdOf } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import { chatMaxProcesses, DEFAULT_CHAT_IDLE_TIMEOUT_MS } from "./chat-limits.js";
import { ChatLiveRecord, liveRecordFile } from "./chat-live-record.js";
import { ChatManager } from "./chat-manager.js";
import { realSpawn } from "./chat-process.js";
import { planReconnect } from "./chat-restart-reconnect.js";
import { sessionHeldProbe } from "./chat-session-holder.js";
import { installChatRuntime } from "./chat-registry.js";
import { AssistantConversationRuntime, installAssistantConversations } from "./assistant-conversation.js";
import { CreatorWorkspaceTasks, installCreatorChatRuntime } from "./creator-workspace.js";
import { createChatGuard, createChatOriginVerdict } from "./chat-guard.js";
import { createChatRoutes } from "./routes.js";
import { swPython } from "../core/sw-python.js";
import { loopbackUrl, swTurnGrants, swTurnRunnerOn } from "../core/sw-turn-grants.js";
import { createSwTurnRoutes } from "./turn-routes.js";
import { swKnownStepModelCapabilities, swStepModelCapabilities, swWorktreeCapabilities, swWorktreeKnows } from "../core/sw-capabilities.js";
import { isSwDraft } from "../core/sw-draft.js";
import { getSharedSwChangeReader } from "../core/sw-change-reader.js";
import { createSwContinue } from "../external/sw-start/continue-change.js";
import { createSwSend, isSwChatId, isSwChatOf2Project, swChatTask, swPastesDir, pasteRootOf } from "./chat-sw.js";
import { createSwChatStop } from "./chat-sw-stop.js";
import { answerOpenOf, createRefusalOf, launchFactsOf, viewFactsOf } from "./chat-facts.js";
import { lastKnownTaskViewSetting, noteTaskViewSetting, taskShownAsChat } from "./task-view.js";

export interface ChatWiringDeps {
  app: Hono;
  upgradeWebSocket: UpgradeWebSocket<WebSocket, { onError: (err: unknown) => void }>;
  ptyManager: PtyManager;
  store: SdkSessionsStore;
  sessionWatcher: SessionWatcher;
  projectManager: ProjectManager;
  config: ServerConfig;
  policy: TrustedOriginPolicy;
  honoHost: string;
  readSettings: () => Promise<GlobalSettings>;
  env?: NodeJS.ProcessEnv;
}

export function idleLimitMs(env: NodeJS.ProcessEnv): number {
  const n = Number.parseInt(env.SHIPWRIGHT_CHAT_IDLE_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_CHAT_IDLE_TIMEOUT_MS;
}

export function wireChat(w: ChatWiringDeps): ChatManager & { reconnectAfterRestart(): Promise<void>; flushRecord(limitMs: number): Promise<unknown> } {
  const env = w.env ?? process.env;
  // Every read of the setting by the chat side also notes it for the pty create gate, which needs it synchronously (R-16).
  let remoteStore: { noteSetting(on: boolean): void } | undefined; // the manager's, once built
  const readSettings = async () => {
    const settings = await w.readSettings();
    noteTaskViewSetting(settings.taskView);
    remoteStore?.noteSetting(settings.chatRemoteControl === true); // every successful read; the store ignores them once a save happened (R-1)
    return settings;
  };
  const centralRootFor = pasteRootOf((id) => w.projectManager.getAll().find((p) => p.id === id), (t: { taskId?: string; projectId?: string; cwd?: string }) => centralRootForTask(t, () => w.projectManager.getAll()));
  const pty: ChatDeps["pty"] = { has: (id) => w.ptyManager.get(id) !== undefined, stoppingSince: (id) => w.ptyManager.stoppingSince(id), preflight: (id) => w.ptyManager.preflight(id) };
  const projectById = (id: string) => w.projectManager.getAll().find((pr) => pr.id === id);
  const swTask = (id: string) => swChatTask(id, projectById, getSharedSwChangeReader(), env);
  const swFlow = createSwContinue({});
  const deps: ChatDeps = {
    getTask: (id) => (isSwChatId(id) ? swTask(id) : w.store.get(id)),
    swSend: createSwSend(projectById, undefined, swFlow),
    swStop: createSwChatStop({ getProjectById: projectById, flow: swFlow }),
    swPastesDir: (id) => swPastesDir(id, projectById),
    isSwDraft: (task) => isSwDraft(task, w.projectManager.getAll().find((pr) => pr.id === task.projectId)),
    refreshTask: (id) => (isSwChatId(id) ? Promise.resolve(swTask(id)) : w.store.refreshRowFromDisk(id)), // like the launch route: a claim written by the daemon must be seen
    // E-3: like the launch route, so a later terminal Launch resumes this session instead of re-creating it.
    markLaunched: (id) => (isSwChatId(id) ? Promise.resolve() : markTaskLaunched(w.store, id)), // a persist failure rejects; the manager turns it into a warning notice
    saveThreadId: (id, threadId) => saveThreadId(w.store, id, threadId),
    pty,
    sessionHeld: sessionHeldProbe(pty),
    classifyAssistant: (task) => classifyAssistantTask(task, w.config.leadsRoot),
    folderTrust: (folder) => checkFolderTrust(folder),
    findSession: async (uuid) => (await w.sessionWatcher.findByUuid(uuid)) ?? null,
    pastesDir: (task) => {
      const central = centralRootFor(task);
      return central ? { dir: path.join(central, "pastes"), central: true } : { dir: path.join(realCwdOf(task) ?? task.cwd, PASTES_DIR), central: false };
    },
    picturesDir: (task) => centralPicturesDir(task),
    resolveCli: () => chooseCli({ env, host: w.honoHost, warn: (m) => console.warn(`[chat] ${m}`) }),
    taskView: async () => (await readSettings()).taskView,
    chatDefaults: async () => chatDefaults(await readSettings(), env),
    spawn: realSpawn,
    env: () => toSpawnEnv(buildChatEnv(env)),
    now: () => Date.now(),
    idleMs: idleLimitMs(env),
    maxProcesses: chatMaxProcesses(env), // SHIPWRIGHT_CHAT_MAX_PROCESSES
  };
  const creatorTasks = new CreatorWorkspaceTasks(w.config.leadsRoot);
  let manager: ChatManager;
  const conversations = new AssistantConversationRuntime({defaults:deps.chatDefaults,leadsRoot:w.config.leadsRoot, leadwrightCheckoutRoot:w.config.leadwrightCheckoutRoot, holder:deps.sessionHeld, isLive:key => manager.isLive(key), attached:key => (manager.sessionOf(key)?.listenerCount ?? 0)>0});
  const managerDeps: ChatDeps = {
    assistantConversations: conversations,
    ...deps,
    getTask: (id) => creatorTasks.get(id) ?? deps.getTask(id),
    refreshTask: (id) => Promise.resolve(creatorTasks.get(id) ?? deps.refreshTask?.(id)),
    markLaunched: (id) => creatorTasks.get(id) ? Promise.resolve() : deps.markLaunched(id),
    isCreatorTask: (id) => creatorTasks.get(id) !== undefined,
    isOrganizationCreatorTask:id=>creatorTasks.isOrganization(id),
    organizationCreatorInput:(id,message)=>creatorTasks.organizationInput(id,message),
    pastesDir: task => creatorTasks.get(task.taskId) ? { dir: path.join(task.cwd, PASTES_DIR), central: false } : deps.pastesDir(task),
  };
  manager = new ChatManager(managerDeps);
  installAssistantConversations({conversations,manager});
  installCreatorChatRuntime({ manager, tasks: creatorTasks, deps: managerDeps });
  remoteStore = manager.remote;
  const record = new ChatLiveRecord(liveRecordFile(w.config.registryDir, w.config.port));
  const reconnectAfterRestart = planReconnect(manager, record, deps, readSettings); // read before any request; run once the server listens
  const flushRecord = (limitMs: number) => manager.lifecycle.flush(limitMs); // the server's shutdown waits for it
  void readSettings().catch(() => undefined); // primed at boot (the gate's setting and the store's); a read that failed once is repaired by the next successful one
  const setting = async () => (await readSettings()).taskView;
  const audit = sharedOperatorRouteAudit(w.config.registryDir);
  installChatRuntime(Object.assign(manager, {
    originAllows: createChatOriginVerdict({ policy: w.policy, audit }),
    launchFacts: launchFactsOf(deps, setting), // the launch route's view (unit 3, E-1)
    viewFacts: viewFactsOf(manager, deps, setting), // the view switch (unit 4)
    answerOpenNow: (id: string) => answerOpenOf(manager, id),
    remoteSettingSaved: (on: boolean) => manager.settingSavedForRemote(on),
    removeTaskPictures: async (task: Parameters<ChatDeps["picturesDir"]>[0]) => {
      const dir = deps.picturesDir(task);
      if (dir !== null) await removeTask(dir);
    },
    operatorGuard: createOperatorRouteGuard({ policy: w.policy, audit }), // POST /api/external/tasks/:id/view
  }));
  const gateVerdict = composeChatGate(w.ptyManager as never, manager, (id) => taskShownAsChat(lastKnownTaskViewSetting(), w.store.get(id)));
  Object.assign(manager, { createRefusal: createRefusalOf(setting, gateVerdict) });
  createChatRoutes({
    manager,
    deps,
    guard: createChatGuard({ policy: w.policy, audit, taskView: setting, swChange: (id) => swTask(id) !== undefined, swProjectChange: (id) => isSwChatOf2Project(id, projectById) }),
    upgradeWebSocket: w.upgradeWebSocket,
    centralRootFor,
    pastesKeepLast: w.config.claudePastesKeepLast,
  })(w.app);
  // Looked up once, at the server's start; never a Python that lies inside a project.
  swPython.configure(() => w.projectManager.getAll().filter((p) => !p.synthesized).map((p) => p.path));
  // The turn port of Shipwright 2.0 loops: not there at all with SHIPWRIGHT_SW_TURN_RUNNER=0.
  if (swTurnRunnerOn(env)) {
    const modelCapabilities = (grant: { worktree: string }) => swStepModelCapabilities(grant.worktree);
    const knownModelCapabilities = (grant: { worktree: string }) => swKnownStepModelCapabilities(grant.worktree);
    const canStopNow = (grant: { worktree: string }) => {
      void swWorktreeCapabilities(grant.worktree);
      return () => swWorktreeKnows(grant.worktree, "runner-stop-now");
    };
    w.app.route("/", createSwTurnRoutes({ grants: swTurnGrants, manager, options: { env }, modelCapabilities, knownModelCapabilities, canStopNow }));
    swTurnGrants.configure(loopbackUrl(w.honoHost, w.config.port));
  }
  const creatorContentTask = (id: string) => {
    const task = creatorTasks.get(id);
    return task && deps.folderTrust(task.cwd).trusted ? task : undefined;
  };
  const creatorContentDeps: ChatDeps = { ...managerDeps, getTask: creatorContentTask,
    refreshTask: async id => creatorContentTask(id) };
  createChatRoutes({
    manager,
    deps: creatorContentDeps,
    guard: createChatGuard({ policy: w.policy, audit, taskView: async () => "chat", creatorContent: true }),
    upgradeWebSocket: w.upgradeWebSocket,
    centralRootFor: () => null,
    pastesKeepLast: w.config.claudePastesKeepLast,
    creatorContentOnly: true,
  })(w.app);
  // A hard exit kills the children too (the server's own `exit` handler path); idempotent with an earlier killAll.
  process.on("exit", () => manager.killAll());
  return Object.assign(manager, { reconnectAfterRestart, flushRecord });
}
