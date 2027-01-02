import { assistantPath } from "../core/leadwright-home-paths.js";
import path from "node:path";
import type { Hono, MiddlewareHandler } from "hono";
import { readLeadwrightState } from "../core/leadwright-state-reader.js";
import { folderTrustLookup } from "../external/assistant-start/folder-trust.js";
import { checkLeadwrightConfigAgreement } from "../core/leadwright-cli-env.js";
import { createSetupAccess } from "../core/setup-access.js";
import { isAbsoluteFolder } from "./org-assistant-edit.js";
import type { AssistantWizardRouteDeps } from "./org-assistant-wizard.js";
import type { LeadwrightCliOutcome, runLeadwrightCli, runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";

const BASE = "/api/org/assistants";
const ID = /^(?!you$)[a-z0-9][a-z0-9-]*$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pageToken = (value: unknown): value is string => typeof value === "string" && /^\d{1,5}\.[a-f0-9]{64}$/.test(value);
const SETUP_STATUS_TIMEOUT_MS = 45_000;
// First setup checks the host twice and applies owner-only permissions to
// the credential directory and files. On Windows each ACL check is a process.
const SETUP_INIT_TIMEOUT_MS = 120_000;
const text = (value: unknown): value is string => typeof value === "string" && value.length <= 2048;
const strings = (value: unknown, limit = 128): value is string[] => Array.isArray(value) && value.length <= limit && value.every(text);
const object = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;

const localFolder = (value: unknown): value is string => isAbsoluteFolder(value) && /^(?:[A-Za-z]:[\\/]|\/(?![\\/]))/.test(value);

function projectFolders(input: Record<string, unknown>, registered: readonly { id: string; path: string }[]): string[] | null {
  const known = new Map(registered.map(({ id, path }) => [id, path]));
  const { projectIds, projectFolders: folders = [] } = input;
  if (!strings(projectIds, 32) || !strings(folders, 32) || projectIds.some((id) => !known.has(id)) ||
      !folders.every(localFolder)) return null;
  const paths = [...new Set([...projectIds.map((id) => known.get(id)!), ...folders])];
  return paths.length <= 32 ? paths : null;
}

function setupView(outcome: LeadwrightCliOutcome) {
  if (outcome.kind === "ok") {
    const { setup, findings, observerSkill, watcherReady, historyReady } = outcome.reply;
    if ((setup === "ready" || setup === "missing" || setup === "blocked") && strings(findings, 32)) {
      return { setup, findings: findings.filter((item) => /^[a-z0-9:-]{1,100}$/.test(item)),
        ...(text(observerSkill) ? { observerSkill } : {}), ...(watcherReady === true ? { watcherReady: true } : {}), ...(historyReady === true ? { historyReady: true } : {}) };
    }
  }
  return { setup: "blocked", findings: [outcome.kind === "not_configured" ? "install-missing" :
    outcome.kind === "transport_failed" ? (outcome.missingFeature === "homeLayout" ? "setup-unavailable" : "setup-call-failed") : "setup-unavailable"] };
}

function sourceCatalog(outcome: LeadwrightCliOutcome) {
  if (outcome.kind !== "ok") return null;
  const { projects, protectedProjects, codex, claude, incomplete, nextPage, pageChanged } = outcome.reply;
  if (!strings(projects) || typeof incomplete !== "boolean" || !Array.isArray(codex) || !Array.isArray(claude) ||
      codex.length > 128 || claude.length > 128) return null;
  type Session = { project: string; at: string; title?: string } & ({ sessionId: string } | { threadId: string; rollout: string });
  const rows = (raw: unknown[], source: "claude" | "codex") => raw.flatMap<Session>((value) => {
    const session = object(value);
    const id = session?.[source === "claude" ? "sessionId" : "threadId"];
    if (!session || typeof id !== "string" || !UUID.test(id) || !text(session.project) || !projects.includes(session.project) || !text(session.at)) return [];
    const title = session.title;
    const meta = { project: session.project, at: session.at,
      ...(typeof title === "string" && title.length <= 180 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(title) ? { title } : {}) };
    return source === "claude" ? [{ sessionId: id, ...meta }] :
      text(session.rollout) ? [{ threadId: id, rollout: session.rollout, ...meta }] : [];
  });
  return { projects, ...(strings(protectedProjects) ? { protectedProjects: protectedProjects.filter((p) => projects.includes(p)) } : {}), claude: rows(claude, "claude"), codex: rows(codex, "codex"), incomplete,
    ...(pageToken(nextPage) ? { nextPage } : {}), ...(pageChanged === true ? { pageChanged } : {}) };
}

export function mountOrgOnboarding(app: Hono, deps: AssistantWizardRouteDeps, cap: MiddlewareHandler, read: typeof runLeadwrightCli, write: typeof runLeadwrightOperatorCli) {
  const root = { leadsRoot: deps.leadsRoot };
  const configured = { ...root, sdkSessionsPath: deps.sdkSessionsPath };
  const checkout = deps.leadwrightCheckoutRoot;
  const projects = () => deps.setupProjects?.() ?? [];
  const browserIntent: MiddlewareHandler = async (c, next) => c.req.header("x-shipwright-client") === "wizard"
    ? next() : c.json({ error: "client_header_required" }, 403);
  const canSetup = deps.setupAccess ?? createSetupAccess({ host: deps.honoHost, port: deps.setupPort });
  const accessRequired = "setup-access-required";
  app.get(BASE + "/setup-presence", browserIntent, async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!await canSetup(c)) return c.json({ ready: false });
    await next();
  }, deps.operatorGuard, async (c) => {
    if (!checkout) return c.json({ ready: false });
    const agreement = checkLeadwrightConfigAgreement({ checkoutRoot: checkout, childEnv: process.env, ...configured });
    if (!agreement.ok || agreement.configPath === null) return c.json({ ready: false });
    const state = setupView(await read(checkout, ["setup", "status"], { ...root, timeoutMs: SETUP_STATUS_TIMEOUT_MS }));
    return c.json({ ready: state.setup === "ready" });
  });
  app.get(BASE + "/onboarding", browserIntent, async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!await canSetup(c)) return c.json({ setup: "blocked", findings: [accessRequired], canSetup: false, projects: [] });
    await next();
  }, deps.operatorGuard, async (c) => {
    return c.json({ ...setupView(await read(checkout, ["setup", "status"], { ...root, timeoutMs: SETUP_STATUS_TIMEOUT_MS })), canSetup: true,
      projects: projects().map(({ id, name }) => ({ id, name })) });
  });
  const requireSetupAccess: MiddlewareHandler = async (c, next) => {
    if (!await canSetup(c)) return c.json({ error: accessRequired }, 403);
    await next();
  };
  app.get(BASE + "/claude-trust", browserIntent, requireSetupAccess, deps.operatorGuard, (c) => {
    c.header("Cache-Control", "no-store");
    if (!checkout || !path.isAbsolute(deps.leadsRoot)) return c.json({ state: "unavailable" });
    const guidance = c.req.query("guidance") === "1" ? { folder: deps.leadsRoot } : {};
    const trust = folderTrustLookup(deps.folderTrustDeps, true);
    if (!trust) return c.json({ state: "unknown", ...guidance });
    if (trust(deps.leadsRoot).trusted) return c.json({ state: "root_trusted" });

    const saved = (deps.readState ?? readLeadwrightState)(deps.leadsRoot);
    if (!saved.ok && saved.reason !== "absent") return c.json({ state: "unknown", ...guidance });
    const active = Object.entries(saved.ok ? saved.state.assistants ?? {} : {})
      .filter(([id, assistant]) => ID.test(id) && assistant.status === "active");
    const trusted = active.filter(([id]) => trust(assistantPath(deps.leadsRoot, id, "work")).trusted).length;
    const state = active.length === 0 || trusted === 0 ? "needed" : trusted === active.length ? "current_trusted" : "partial";
    return c.json({ state, ...guidance });
  });
  app.post(BASE + "/onboarding", cap, deps.operatorGuard, browserIntent, requireSetupAccess, async (c) => {
    const input = object(await c.req.json().catch(() => null));
    const readableProjects = input === null ? null : projectFolders(input, projects());
    if (!input || readableProjects === null || !strings(input.skillRoots, 32) || !strings(input.syncRoots, 32) ||
        Object.hasOwn(input, "syncFolderApprovals") || (input.localOnly !== undefined && input.localOnly !== true) ||
        (input.syncRoots.length === 0) !== (input.localOnly === true)) return c.json({ error: "invalid_setup" }, 400);
    const setup = await read(checkout, ["setup", "init"], { ...root, timeoutMs: SETUP_INIT_TIMEOUT_MS, input: { setup: {
      port: deps.setupPort, ipv6: deps.honoHost === "::1" || deps.honoHost === "[::1]", sdkSessionsPath: deps.sdkSessionsPath,
      skillRoots: input.skillRoots, syncRoots: input.syncRoots, ...(input.localOnly === true ? { localOnly: true } : {}),
      readableProjects,
    } } });
    return c.json(setupView(setup));
  });
  app.post(BASE + "/onboarding/extend", cap, deps.operatorGuard, browserIntent, requireSetupAccess, async (c) => {
    const input = object(await c.req.json().catch(() => null));
    const readableProjects = input === null ? null : projectFolders(input, projects());
    if (!input || Object.keys(input).some((key) => !["projectIds", "projectFolders", "skillRoots"].includes(key)) ||
        readableProjects === null || !strings(input.skillRoots, 32) ||
        !input.skillRoots.every(localFolder) ||
        input.skillRoots.length + readableProjects.length === 0) return c.json({ error: "invalid_setup" }, 400);
    const setup = setupView(await read(checkout, ["setup", "extend"], {
      ...root, timeoutMs: SETUP_INIT_TIMEOUT_MS, input: { setup: { skillRoots: [...new Set(input.skillRoots)], readableProjects } },
    }));
    const { setup: state, findings } = setup;
    return c.json(state === "missing" ? { setup: "blocked", findings: ["daemon-config"] } : { setup: state, findings });
  });
  app.post(BASE + "/read-folder-check", cap, deps.operatorGuard, browserIntent, async (c) => {
    const input = object(await c.req.json().catch(() => null));
    const folder = input?.folder;
    if (!text(folder) || !folder || folder.length > 1024) return c.json({ error: "invalid_folder" }, 400);
    const checked = await write(checkout, ["observation", "sources", "--folder", folder], {
      ...configured, requiredCommandUsage: "observation sources --stdin", timeoutMs: 15_000,
    });
    const access = checked.kind === "ok" ? checked.reply.folderAccess : undefined;
    return c.json({ access: access === "local" || access === "protected" || access === "blocked" ? access : "unknown" });
  });
  app.get(BASE + "/observation-sources", deps.operatorGuard, async (c) => {
    const session = c.req.query("session");
    const assistant = c.req.query("assistant");
    const sourcePage = c.req.query("page");
    if (sourcePage !== undefined && (!pageToken(sourcePage) || session !== undefined || assistant === undefined)) {
      return c.json({ error: "invalid_observation_scope" }, 400);
    }
    if (assistant !== undefined && !ID.test(assistant)) return c.json({ error: "invalid_assistant_id" }, 400);
    if (session !== undefined && !UUID.test(session)) return c.json({ error: "invalid_session_id" }, 400);
    const catalog = sourceCatalog(await write(checkout, ["observation", "sources", ...(session ? [session] : []), ...(assistant ? ["--assistant", assistant] : [])], {
      ...configured, requiredCommandUsage: "observation sources --stdin", timeoutMs: 30_000, ...(sourcePage ? { input: { sourcePage } } : {}),
    }));
    return catalog === null ? c.json({ error: "observation_sources_unavailable" }, 503) : c.json(catalog);
  });
  app.post(BASE + "/watcher-sources", cap, deps.operatorGuard, browserIntent, async (c) => {
    const input = object(await c.req.json().catch(() => null));
    const { session, readRoots, protectedReadRoots, sourcePage } = input ?? {};
    if (!input || (session !== undefined && (typeof session !== "string" || !UUID.test(session))) ||
        (sourcePage !== undefined && (!pageToken(sourcePage) || session !== undefined)) ||
        !strings(readRoots, 32) || !strings(protectedReadRoots, 32) ||
        ![...readRoots, ...protectedReadRoots].every(localFolder) ||
        !protectedReadRoots.every((folder) => readRoots.includes(folder))) {
      return c.json({ error: "invalid_observation_scope" }, 400);
    }
    const catalog = sourceCatalog(await write(checkout, ["observation", "watcher-sources", ...(session ? [session] : [])], {
      ...configured, requiredCommandUsage: "observation watcher-sources --stdin", timeoutMs: 30_000,
      input: { record: { readRoots, protectedReadRoots }, ...(sourcePage ? { sourcePage } : {}) },
    }));
    return catalog === null ? c.json({ error: "observation_sources_unavailable" }, 503) : c.json(catalog);
  });
  app.post(BASE + "/observation-history-source", cap, deps.operatorGuard, browserIntent, async (c) => {
    c.header("Cache-Control", "no-store");
    const input = object(await c.req.json().catch(() => null));
    const { session, client, project, assistant, readRoots, protectedReadRoots } = input ?? {};
    if (input === null || Object.keys(input).some((key) => !["session", "client", "project", "assistant", "readRoots", "protectedReadRoots"].includes(key)) ||
        typeof session !== "string" || !UUID.test(session) || (client !== "claude" && client !== "codex") || !localFolder(project)) {
      return c.json({ error: "invalid_observation_scope" }, 400);
    }
    let record: { readRoots: string[]; protectedReadRoots: string[] } | undefined;
    if (assistant === undefined) {
      if (!strings(readRoots, 32) || !strings(protectedReadRoots, 32) ||
          ![...readRoots, ...protectedReadRoots].every(localFolder) || !protectedReadRoots.every((folder) => readRoots.includes(folder))) {
        return c.json({ error: "invalid_observation_scope" }, 400);
      }
      record = { readRoots, protectedReadRoots };
    } else if (typeof assistant !== "string" || !ID.test(assistant) || readRoots !== undefined || protectedReadRoots !== undefined) {
      return c.json({ error: "invalid_observation_scope" }, 400);
    }
    const outcome = await write(checkout, ["observation", "history-source", session, ...(assistant ? ["--assistant", assistant] : [])], {
      ...configured, requiredCommandUsage: "observation history-source <session> --stdin", timeoutMs: 45_000,
      input: { historySource: { client, project }, ...(record ? { record } : {}) },
    });
    if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported") return c.json({ status: "unsupported" });
    if (outcome.kind !== "ok") return c.json({ error: "observation_sources_unavailable" }, 503);
    const source = object(outcome.reply.source);
    if (source?.status === "unavailable" || source?.status === "incomplete") return c.json({ status: source.status });
    if (source?.status === "available" && source.project === project && typeof source.firstAt === "string" &&
        typeof source.lastAt === "string" && Number.isFinite(Date.parse(source.firstAt)) && Number.isFinite(Date.parse(source.lastAt)) &&
        Date.parse(source.firstAt) <= Date.parse(source.lastAt) && typeof source.incomplete === "boolean") {
      return c.json({ status: "available", project, firstAt: source.firstAt, lastAt: source.lastAt, incomplete: source.incomplete });
    }
    return c.json({ error: "observation_sources_unavailable" }, 503);
  });
  app.post(BASE + "/:id/codex-session/:thread", cap, deps.operatorGuard, browserIntent, requireSetupAccess, async (c) => {
    c.header("Cache-Control", "no-store");
    const id = c.req.param("id");
    const thread = c.req.param("thread");
    const input = object(await c.req.json().catch(() => null));
    if (id === undefined || thread === undefined || !ID.test(id) || !UUID.test(thread) || !validCodexSessionRequest(input)) return c.json({ error: "invalid_codex_session" }, 400);
    const outcome = await write(checkout, ["observation", "codex-session", thread, "--assistant", id], {
      ...configured, requiredCommandUsage: "observation codex-session <session> --assistant <id> --stdin", timeoutMs: 45_000,
      input: { codexSession: input },
    });
    if (outcome.kind === "transport_failed" && outcome.code === "command_unsupported") return c.json({ result: "unsupported" });
    if (outcome.kind === "refused") return c.json({ error: "codex_session_refused" }, 409);
    const view = outcome.kind === "ok" ? codexSessionView(outcome.reply.session, input.action) : null;
    return view === null ? c.json({ error: "codex_session_unconfirmed", outcomeUnknown: input.action !== "inspect" }, 502) : c.json(view);
  });
  app.get(BASE + "/:id/observation-scope", deps.operatorGuard, async (c) => {
    const id = c.req.param("id");
    if (id === undefined || !ID.test(id)) return c.json({ error: "invalid_assistant_id" }, 400);
    const outcome = await read(checkout, ["state", "get", id], configured);
    if (outcome.kind !== "ok" || outcome.reply.id !== id) return c.json({ error: "observation_scope_unavailable" }, 503);
    const assistant = object(outcome.reply.assistant);
    if (assistant === null || !Number.isSafeInteger(assistant.rev)) return c.json({ error: "observation_scope_unavailable" }, 503);
    return c.json({ rev: assistant.rev, sources: publicObservationSources(assistant.observationSources), editable: assistant.status !== "archived" });
  });
  app.post(BASE + "/:id/observation-scope", cap, deps.operatorGuard, browserIntent, async (c) => {
    const id = c.req.param("id");
    const input = object(await c.req.json().catch(() => null));
    if (id === undefined || !ID.test(id) || typeof input?.rev !== "number" || !Number.isSafeInteger(input.rev) || input.rev < 1 || !object(input.sources)) {
      return c.json({ error: "invalid_observation_scope" }, 400);
    }
    const outcome = await write(checkout, ["state", "update", id, "--if-match", String(input.rev), "--group", "observation"],
      { ...configured, input: { change: { observationSources: input.sources } } });
    if (outcome.kind === "ok" && outcome.reply.id === id) return c.json({ saved: true });
    if (outcome.kind === "refused" && outcome.exit === "validation") return c.json({ error: "observation_scope_validation" }, 400);
    if (outcome.kind === "refused" && outcome.exit === "conflict") return c.json({ error: "observation_scope_refused" }, 409);
    return c.json({ error: "observation_scope_unconfirmed", outcomeUnknown: true }, 502);
  });
}


function validCodexSessionRequest(input: Record<string, unknown> | null): input is Record<string, unknown> {
  if (!input) return false;
  const { action, revision, folders } = input;
  if (action === "inspect") return Object.keys(input).length === 1;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) return false;
  return action === "replay" ? Object.keys(input).length === 2 :
    action === "save-folders" && Object.keys(input).length === 3 && strings(folders, 8) && folders.every(localFolder);
}

function codexSessionView(value: unknown, action: unknown) {
  const view = object(value);
  if (!view || typeof view.revision !== "number" || !Number.isSafeInteger(view.revision) || view.revision < 1) return null;
  const { revision, result, candidates, selected, incomplete, replayActive } = view;
  if (action === "inspect") {
    return result === "inspected" && strings(candidates, 32) && candidates.every(localFolder) &&
      strings(selected, 8) && selected.every(localFolder) && typeof incomplete === "boolean" && typeof replayActive === "boolean"
      ? { result, revision, candidates, selected, incomplete, replayActive } : null;
  }
  return (action === "save-folders" && result === "saved") || (action === "replay" && result === "queued") ? { result, revision } : null;
}

function publicObservationSources(value: unknown) {
  const sources = object(value);
  if (sources === null) return null;
  const result = { ...sources };
  for (const client of ["claude", "codex"]) {
    const choice = object(sources[client]);
    if (choice?.mode !== "sessions" || !Array.isArray(choice.sessions)) continue;
    const sessions = choice.sessions.flatMap((value) => {
      const row = object(value);
      if (row === null) return [];
      const history = object(row.history);
      if (history === null) {
        return [client === "codex" ? { threadId: row.threadId, project: row.project, rollout: row.rollout } : row];
      }
      const window = object(history.window);
      const mode = window?.mode;
      const kind = mode === "now" || mode === "all" ? { kind: mode } :
        mode === "date" && typeof window?.from === "string" ? { kind: mode, at: window.from } : undefined;
      if (kind === undefined) return [];
      const id = client === "claude" ? { sessionId: row.sessionId } : { threadId: row.threadId };
      return [{ ...id, project: row.project, history: { start: kind,
        ...(typeof history.alias === "string" ? { alias: history.alias } : {}) } }];
    });
    result[client] = { mode: "sessions", sessions };
  }
  return result;
}
