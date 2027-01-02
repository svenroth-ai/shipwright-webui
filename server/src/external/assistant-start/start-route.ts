/*
 * start-route.ts — POST /api/external/tasks/:id/start-in-terminal
 * (assistant-sessions WU 4A1, AS-1; brief 3b, 5c; spike WU S, PR #642).
 *
 * Starts a task one of Leadwright's assistants claimed as an interactive
 * Claude Code session in the task's terminal, on the server, with no browser
 * involved. It trusts nothing from the request: no body is read. Everything
 * comes from Leadwright's `task-launch-spec <taskId> --webui-checkout <dir>`
 * (LW 4C), run through the one CLI client (core/leadwright-cli-client.ts:
 * contract check first, exit codes respected, the daemon config must agree
 * with the WebUI's leads folder and task list), and checked by
 * `launch-spec-check.ts` before anything starts.
 *
 * Callers (start-auth.ts): Leadwright's daemon with its token, or the
 * operator's browser behind the org write guard and the operator-route guard.
 *
 * Refusals, each before any terminal exists:
 *   404 task_not_found · 404 leadwright_not_set_up (no leadwright.json;
 *   presence gating) · 503 leadwright_state_unusable (broken is not absent) ·
 *   409 launch_invalid_state (a done task, as the ordinary launch) · 409
 *   task_not_claimed · 409 claimed_by_non_assistant · 409
 *   start_in_progress · 409 terminal_already_running · 409
 *   already_started (WU 4A2: the row records a start that is not
 *   interrupted, here or in another WebUI server) · 409
 *   session_already_exists (a transcript exists for a task never started
 *   here) · 409 folder_untrusted (spike 1:
 *   Claude Code's trust dialog would wait with "No, exit" preselected) · 503
 *   leadwright_not_configured · 503 claude_cli_unusable · the CLI client's own
 *   answers (403 denied, 404 not found, 409 leadwright_config_mismatch, 502
 *   ...) · 409 launch_spec_refused · 409 claim_changed (the claim moved while
 *   Leadwright answered) · 503 state_not_saved (the start could not be
 *   recorded; nothing started).
 *
 * Start once (WU 4A2, session-run.ts): the task row is marked started
 * (`awaiting_external_start`, `launchedAt`, `assistantSession`) under the
 * task list's lock BEFORE the process exists, and a failed spawn takes it
 * back. An interrupted session is started again only by a request (never by
 * the WebUI itself): with a transcript it resumes (`--resume`, the same
 * freshly checked perimeter). Without a transcript, previously dispatched
 * or uncertain managed input blocks a fresh start to prevent replay.
 */
import { assistantPath } from "../../core/leadwright-home-paths.js";
import { realpathSync } from "node:fs";
import { Hono, type MiddlewareHandler } from "hono";

import { checkLeadwrightCliContract, leadwrightCliEntry, runLeadwrightCli, type RunLeadwrightCliOptions } from "../../core/leadwright-cli-client.js";
import { checkLeadwrightConfigAgreement, configMismatchLog, leadwrightChildEnv } from "../../core/leadwright-cli-env.js";
import { leadwrightCliHttp } from "../../core/leadwright-cli-http.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { PtySpawnFailedError, type PtyManager } from "../../terminal/pty-manager.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import type { ReadStateFn } from "./assistant-task.js";
import { claudeArgv, claudeEnv, type ClaudeExecutable } from "./claude-launch.js";
import { checkFolderTrust, type FolderTrust } from "./folder-trust.js";
import { ASSISTANT_ID_RE, checkLaunchSpec, type LaunchSpecFsDeps } from "./launch-spec-check.js";
import { SPAWNED_RUNS, STARTS_IN_FLIGHT, STOP_WAIT_MS, assessLiveness, claimStartSlot, recordInterrupted, releaseStartSlot, sessionAssistant, slotOf, type RunStore } from "./session-run.js";
import { hashOf } from "../assistant-answer/answer-text.js";
import { promptAdmission, awaitModelProof, budgetReceiptPath, checkModelProof, launchBudgetOf, sameLaunchBudget } from "./model-proof.js";
import { dispatchInitialPrompt } from "./initial-prompt.js";
import { startCallerOf } from "./start-auth.js";
import { PtyCreateRefusedError, PtyStrandedError } from "../../terminal/pty-create-gate.js";
import { SW_DRAFT_REFUSAL } from "../../core/sw-draft.js";
import { chatSessionRefusal } from "../../chat/chat-registry.js";
import { isChatGateReason } from "../../terminal/pty-gate-compose.js";

export const START_ROUTE = "/api/external/tasks/:id/start-in-terminal";

export interface StartStore extends RunStore {
  get(taskId: string): ExternalTask | undefined;
  refreshRowFromDisk(taskId: string): Promise<ExternalTask | undefined>;
}

export interface StartRouteDeps {
  store: StartStore;
  ptyManager: Pick<PtyManager, "get" | "spawn"> & Partial<Pick<PtyManager, "stoppingSince" | "kill" | "write" | "peekTerminalText" | "preflight">>;
  auth: MiddlewareHandler;
  leadsRoot: string;
  leadwrightCheckoutRoot: string | undefined;
  /** The WebUI checkout the guard protects (`--webui-checkout`). */
  webuiCheckout: string;
  /** The WebUI's task list; Leadwright must read the same one. */
  sdkSessionsPath: string;
  readState: ReadStateFn;
  claudeExecutable: () => ClaudeExecutable;
  jsonlExistsOnDisk?: (sessionUuid: string) => Promise<boolean>;
  /** Test seams. */
  cliOptions?: RunLeadwrightCliOptions;
  runCli?: typeof runLeadwrightCli;
  checkContract?: typeof checkLeadwrightCliContract;
  folderTrust?: (folder: string) => FolderTrust;
  specFs?: LaunchSpecFsDeps;
  now?: () => Date;
  modelProofWaitMs?: number;
  /** A saved 2.0 draft (core/sw-draft.ts) starts only through `sw start`. */
  isSwDraft?: (task: ExternalTask) => boolean;
}

export function createStartRouter(deps: StartRouteDeps): Hono {
  const app = new Hono();
  const inFlight = STARTS_IN_FLIGHT; // shared with liveness: a start about to spawn is never "interrupted"
  const runCli = deps.runCli ?? runLeadwrightCli;
  const checkContract = deps.checkContract ?? checkLeadwrightCliContract;
  const trustOf = deps.folderTrust ?? ((folder: string) => checkFolderTrust(folder));
  const now = deps.now ?? (() => new Date());
  // A shell opened before the claim is the operator's: never killed here (plan review).
  const liveTerminal = (taskId: string) => {
    const chat = chatSessionRefusal(taskId); // FR-01.86: a running chat is the session's one writer
    if (chat !== null) return { error: chat };
    const live = deps.ptyManager.get(taskId);
    if (live === undefined) {
      // A killed terminal whose process has not exited yet: a second Claude Code on the same session must not start beside it.
      const since = deps.ptyManager.stoppingSince?.(taskId) ?? null;
      return since !== null && now().getTime() - since < STOP_WAIT_MS ? { error: "terminal_stopping", message: "the task's terminal is still closing; start again in a moment" } : null;
    }
    return isClaudeProgram(live.shell)
      ? { error: "terminal_already_running" }
      : { error: "shell_terminal_open", message: "the task has a shell terminal from before the assistant claimed it; close that terminal, then start again" };
  };
  // Claude Code records trust under the path it starts in; check the plain and the real path.
  const trusted = (folder: string): ReturnType<typeof trustOf> => {
    const plain = trustOf(folder);
    if (plain.trusted) return plain;
    try {
      const real = realpathSync(folder);
      return real === folder ? plain : trustOf(real);
    } catch {
      return plain;
    }
  };

  app.post(START_ROUTE, deps.auth, async (c) => {
    const taskId = c.req.param("id");
    const caller = startCallerOf(c);
    if (caller === null) return c.json({ error: "caller_unverified" }, 401); // mounted without start-auth: never guess from a header
    if (deps.store.get(taskId) === undefined) return c.json({ error: "task_not_found" }, 404);

    const state = deps.readState(deps.leadsRoot);
    if (!state.ok) {
      if (state.reason === "absent") return c.json({ error: "leadwright_not_set_up" }, 404);
      return c.json({ error: "leadwright_state_unusable", reason: state.reason }, 503);
    }
    if (inFlight.has(taskId)) return c.json({ error: "start_in_progress" }, 409);
    inFlight.add(taskId);
    try {
      const task = (await deps.store.refreshRowFromDisk(taskId)) ?? deps.store.get(taskId);
      if (task === undefined) return c.json({ error: "task_not_found" }, 404);
      if (task.state === "done") return c.json({ error: "launch_invalid_state", state: task.state }, 409);
      if (deps.isSwDraft?.(task)) return c.json({ error: "shipwright_2_project", message: SW_DRAFT_REFUSAL }, 409);
      // A wake is started only by the daemon, which owns the daily brake; the operator joins a running wake in its terminal.
      if (caller === "operator" && task.leadTaskKind === "wake") return c.json({ error: "wake_start_daemon_only" }, 409);
      const claimedBy = task.claimedBy;
      if (claimedBy === undefined) return c.json({ error: "task_not_claimed" }, 409);
      if (!ASSISTANT_ID_RE.test(claimedBy) || !Object.hasOwn(state.state.assistants ?? {}, claimedBy)) {
        return c.json({ error: "claimed_by_non_assistant", message: "the task is claimed by someone who is not one of Leadwright's assistants" }, 409);
      }
      const stopped = (assistant: unknown): boolean => {
        const budget = (assistant as { budget?: { usd?: number | null; pause_at?: number } } | undefined)?.budget;
        return budget?.usd === 0 || (typeof budget?.usd === "number" && budget.pause_at === 0);
      };
      if (stopped(state.state.assistants?.[claimedBy])) return c.json({ error: "assistant_budget_stopped" }, 409);
      const originalAssistant = state.state.assistants?.[claimedBy];
      const budget = launchBudgetOf(originalAssistant);
      const capped = typeof budget.usd === "number" && budget.usd > 0;
      const running = liveTerminal(taskId);
      if (running !== null) return c.json(running, 409);
      let slot = slotOf(task);
      // Started before the record existed (WU 4A1) or launched the ordinary way: owner unknown, refused as 4A1 did.
      if (slot === "taken" && task.assistantSession === undefined) {
        return c.json({ error: "session_already_exists", message: "this task already has a session that was not started here" }, 409);
      }
      // An unknown starter (null) never equals a claimant, even one named "unknown".
      if (task.assistantSession !== undefined && sessionAssistant(task.assistantSession) !== claimedBy) {
        return c.json({ error: "session_of_another_assistant", message: "the task's session belongs to another assistant; it is never resumed by this one" }, 409);
      }
      if (slot === "taken") {
        // No terminal here: a start whose process is gone is recorded as interrupted first, then may start again.
        const report = assessLiveness({ row: task, ptyProgram: undefined, isClaudeProgram, screen: null, transcriptExists: true, now: now().getTime() });
        if (report.liveness !== "interrupted") return c.json({ error: "already_started", liveness: report.liveness }, 409);
        try {
          await recordInterrupted(deps.store, taskId, task.assistantSession?.runId, report.reason, now());
        } catch (err) {
          console.warn(`[assistant-start] task ${taskId}: interrupted session not recorded: ${(err as Error).message}`);
          return c.json({ error: "state_not_saved" }, 503);
        }
        slot = "interrupted";
      }
      if (task.assistantSession?.initialPrompt === "dispatching") return c.json({ error: "assistant_prompt_outcome_unknown" }, 409);
      const sessionUuid = task.sessionUuid;
      const transcript = (await deps.jsonlExistsOnDisk?.(sessionUuid)) ?? false;
      if (!transcript && task.assistantSession?.initialPrompt === "dispatched") return c.json({ error: "assistant_prompt_outcome_unknown" }, 409);
      if (slot === "free" && transcript) {
        return c.json({ error: "session_already_exists", message: "this task already has a session that was not started here" }, 409);
      }
      const mode = slot === "interrupted" && transcript ? "resume" : "start";
      const sendInitial = task.assistantSession?.initialPrompt === "pending" || (capped && mode === "start");
      const holdInput = capped || sendInitial;
      // Before Leadwright writes any guard file: the trust dialog would stop the session anyway.
      const trust = trusted(assistantPath(deps.leadsRoot, claimedBy, "work"));
      if (!trust.trusted) {
        return c.json({ error: "folder_untrusted", message: `${trust.reason}. Start Claude Code once in '${deps.leadsRoot}' and trust that folder; every assistant's working folder below it is then trusted.` }, 409);
      }
      if (!deps.leadwrightCheckoutRoot) return c.json({ error: "leadwright_not_configured" }, 503);
      const exe = deps.claudeExecutable();
      if (!exe.ok) {
        console.warn(`[assistant-start] ${exe.reason}`);
        return c.json({ error: "claude_cli_unusable" }, 503);
      }

      const options: RunLeadwrightCliOptions = { ...deps.cliOptions, leadsRoot: deps.leadsRoot, sdkSessionsPath: deps.sdkSessionsPath };
      // Leave room for both CLI calls, startup and admission inside the daemon's 60s request.
      if (capped) options.timeoutMs = Math.min(options.timeoutMs ?? 10_000, 10_000);
      const contract = await checkContract(deps.leadwrightCheckoutRoot, options);
      if (contract.kind !== "ok") {
        const http = leadwrightCliHttp(contract);
        return c.json(http.body, http.status);
      }
      const outcome = await runCli(deps.leadwrightCheckoutRoot, ["task-launch-spec", taskId, "--webui-checkout", deps.webuiCheckout,
        ...(capped ? ["--budget-proof", mode] : [])], options);
      if (outcome.kind !== "ok") {
        const http = leadwrightCliHttp(outcome);
        return c.json(http.body, http.status);
      }
      // The config this call loaded: the session's own CLI calls must load the same one.
      const agreement = checkLeadwrightConfigAgreement(
        { checkoutRoot: deps.leadwrightCheckoutRoot, leadsRoot: deps.leadsRoot, childEnv: leadwrightChildEnv({ leadsRoot: deps.leadsRoot }), sdkSessionsPath: deps.sdkSessionsPath },
        options.configDeps,
      );
      if (!agreement.ok) {
        console.warn(`[assistant-start] ${configMismatchLog(agreement.code)}`);
        return c.json({ error: "leadwright_config_mismatch" }, 409);
      }
      // The perimeter the reply may grant is bounded by what the WebUI itself knows: the row's kind (a wake task is launched only as a
      // wake) and the assistant's own writeRoots in leadwright.json (a Write/Edit rule on any other folder is refused).
      const writeRoots = ((state.state.assistants ?? {})[claimedBy] as { writeRoots?: unknown } | undefined)?.writeRoots;
      const expectation = {
        taskId,
        claimedBy,
        leadsRoot: deps.leadsRoot,
        leadwrightCli: leadwrightCliEntry(deps.leadwrightCheckoutRoot),
        configPath: agreement.configPath,
        kind: task.leadTaskKind ?? "task",
        writeRoots: Array.isArray(writeRoots) ? writeRoots.filter((r): r is string => typeof r === "string") : [],
      };
      const checked = await checkLaunchSpec(outcome.reply, expectation, deps.specFs);
      if (!checked.ok) {
        // The problem names local paths: server log only.
        console.warn(`[assistant-start] launch spec for ${taskId} refused: ${checked.problem}`);
        return c.json({ error: "launch_spec_refused" }, 409);
      }
      const plan = checked.plan;
      const newModelPolicy = budget.learning_model !== undefined;
      const expectedPurpose = (currentState: typeof state.state, stage: unknown) => {
        if (task.leadTaskKind !== "wake") return "assistant";
        const wake = currentState.wakeTaskModels?.[taskId];
        if (wake?.assistant !== claimedBy) return undefined;
        return stage === "watches" || wake.learning ? "learning" : "assistant";
      };
      const pricedModels = newModelPolicy && Array.isArray(contract.reply.pricedModels)
        ? contract.reply.pricedModels.filter((id): id is string => typeof id === "string") : undefined;
      const explicitModel = plan.modelPurpose === "learning"
        ? budget.learning_model === "assistant" ? budget.launch_model
          : budget.learning_model === "inherit" ? undefined : budget.learning_model
        : budget.launch_model;
      if (newModelPolicy && (contract.reply.assistantModelsVersion !== 1 || !plan.modelPurpose ||
          plan.modelPurpose !== expectedPurpose(state.state, originalAssistant?.stage) ||
          (explicitModel !== undefined && plan.model !== explicitModel) || (capped && (!plan.model || !pricedModels?.includes(plan.model))))) {
        return c.json({ error: "assistant_model_unverified" }, 409);
      }
      if (!newModelPolicy && (plan.model !== undefined || plan.modelPurpose !== undefined)) {
        return c.json({ error: "launch_spec_refused" }, 409);
      }

      const modelProof = capped ? checkModelProof(outcome.reply.modelProof, { budget, mode, sessionId: sessionUuid, now: now().getTime(), stage: originalAssistant?.stage ?? "watches",
        promptSha256: sendInitial ? hashOf(plan.firstPromptLine) : null,
        ...(newModelPolicy ? { resolvedModel: plan.model, pricedModels } : {}) }) : null;
      const receipt = modelProof === null ? null : budgetReceiptPath(plan.settingsPath);
      if ((capped && (modelProof === null || receipt === null)) || (holdInput && (deps.ptyManager.peekTerminalText === undefined ||
          deps.ptyManager.kill === undefined || deps.ptyManager.write === undefined))) {
        return c.json({ error: "assistant_model_unverified" }, 409);
      }

      // The claim may have moved while Leadwright answered (about a second on Windows, spike 6a).
      const again = await deps.store.refreshRowFromDisk(taskId);
      if (again?.claimedBy !== plan.assistant || again.sessionUuid !== sessionUuid) return c.json({ error: "claim_changed" }, 409);
      // A close that landed while Leadwright answered must not be followed by a terminal for the closed task.
      if (again.state === "done") return c.json({ error: "launch_invalid_state", state: again.state }, 409);
      const late = liveTerminal(taskId);
      if (late !== null) return c.json(late, 409);

      let argv: string[];
      try {
        argv = claudeArgv(plan, sessionUuid, task.title, mode, modelProof?.model ?? plan.model, sendInitial);
      } catch (err) {
        console.warn(`[assistant-start] argv for ${taskId} refused: ${(err as Error).message}`);
        return c.json({ error: "launch_spec_refused" }, 409);
      }
      // Start once across WebUI servers: the row says "started" under the lock before the process exists.
      try { await deps.ptyManager.preflight?.(taskId); } catch (err) { // a terminal of this task may still run in the PTY host
        if (err instanceof PtyStrandedError) return c.json({ error: err.code, detail: err.message }, 409);
        throw err;
      }
      let claim: Awaited<ReturnType<typeof claimStartSlot>>;
      try {
        claim = await claimStartSlot(deps.store, taskId, plan.assistant, { mode, from: slot, pendingInitialPrompt: sendInitial }, now());
      } catch (err) {
        console.warn(`[assistant-start] task ${taskId}: start not recorded, nothing started: ${(err as Error).message}`);
        return c.json({ error: "state_not_saved" }, 503);
      }
      if (!claim.ok) return c.json({ error: claim.error }, claim.error === "task_not_found" ? 404 : 409);
      // A terminal may have appeared while the record was written (the spawn would hand back that one and this run would tag it).
      const appeared = liveTerminal(taskId);
      if (appeared !== null) {
        await releaseStartSlot(deps.store, taskId, claim.record.runId, claim.prior).catch((e: unknown) => console.warn(`[assistant-start] task ${taskId}: start not taken back: ${(e as Error).message}`));
        return c.json(appeared, 409);
      }
      const latest = deps.readState(deps.leadsRoot);
      const latestAssistant = latest.ok ? latest.state.assistants?.[claimedBy] : undefined;
      const latestBudget = launchBudgetOf(latestAssistant);
      // Legacy model tasks can edit the original SKILL.md. Check current owners
      // again here, including for a draft queued before the skill was shared.
      const sharedSkill = task.leadTaskKind === "skill-check" && latest.ok && latestAssistant !== undefined &&
        Object.entries(latest.state.assistants ?? {}).some(([id, other]) =>
          id !== claimedBy && other.skill === latestAssistant.skill && other.status !== "archived");
      const skillChanged = task.leadTaskKind === "skill-check" && latestAssistant?.skill !== originalAssistant?.skill;
      if (sharedSkill || skillChanged || latestAssistant === undefined || stopped(latestAssistant) || !sameLaunchBudget(budget, latestBudget) ||
          (newModelPolicy && (!latest.ok || expectedPurpose(latest.state, latestAssistant.stage) !== plan.modelPurpose)) ||
          (capped && (latestAssistant.status !== "active" || latestAssistant.stage !== originalAssistant?.stage))) {
        await releaseStartSlot(deps.store, taskId, claim.record.runId, claim.prior).catch((e: unknown) => console.warn("[assistant-start] start reservation could not be released", e));
        if (!latest.ok) return c.json({ error: "leadwright_state_unusable", reason: latest.reason }, 503);
        if (latestAssistant === undefined) return c.json({ error: "claim_changed" }, 409);
        if (sharedSkill || skillChanged) return c.json({
          error: "skill_model_task_scope_changed",
          message: "The original skill or its owners changed. Use the assistant's improvement preview to review the current scope.",
        }, 409);
        if (stopped(latestAssistant)) return c.json({ error: "assistant_budget_stopped" }, 409);
        return c.json({ error: "assistant_budget_changed" }, 409);
      }
      let inputReady = false;
      let spawned: ReturnType<PtyManager["spawn"]>;
      try {
        // `claude` runs Claude Code itself with an argv array: no shell is started and none parses anything.
        spawned = deps.ptyManager.spawn(taskId, {
          cwd: plan.cwd, claude: { program: exe.file, args: argv }, env: claudeEnv(plan, process.env, agreement.configPath),
          ...(holdInput ? { inputReady: () => inputReady } : {}),
        });
        SPAWNED_RUNS.set(spawned, claim.record.runId);
      } catch (err) {
        // Take the record back only when no process came up (a throw after node-pty started one keeps it, and its exit is this run's).
        const came = deps.ptyManager.get(taskId);
        if (came !== undefined) SPAWNED_RUNS.set(came, claim.record.runId);
        else await releaseStartSlot(deps.store, taskId, claim.record.runId, claim.prior).catch((e: unknown) => console.warn(`[assistant-start] task ${taskId}: failed start not taken back: ${(e as Error).message}`));
        if (err instanceof PtyStrandedError) return c.json({ error: err.code, detail: err.message }, 409);
        if (err instanceof PtyCreateRefusedError && isChatGateReason(err.reason)) return c.json({ error: err.reason }, 409); // FR-01.86
        if (err instanceof PtySpawnFailedError && err.isLikelyCwdError) {
          console.warn(`[assistant-start] ${err.message}`);
          return c.json({ error: "task_cwd_unusable" }, 409);
        }
        console.warn(`[assistant-start] spawn failed for ${taskId}: ${(err as Error).message}`);
        return c.json({ error: "pty_spawn_failed" }, 500);
      }
      if (holdInput) {
        const current = () => {
          if (deps.ptyManager.get(taskId) !== spawned) return false;
          const row = deps.store.get(taskId);
          if (row?.assistantSession?.runId !== claim.record.runId || row.claimedBy !== claimedBy || row.state === "done") return false;
          if (capped && (row.sessionUuid !== sessionUuid || row.assistantSession.interruptedAt !== undefined)) return false;
          const state = deps.readState(deps.leadsRoot);
          const assistant = state.ok ? state.state.assistants?.[claimedBy] : undefined;
          return assistant?.status === "active" && assistant.stage === originalAssistant?.stage && sameLaunchBudget(budget, launchBudgetOf(assistant)) &&
            (!newModelPolicy || (state.ok && expectedPurpose(state.state, assistant.stage) === plan.modelPurpose));
        };
        const verified = await awaitModelProof({
          proof: modelProof !== null && receipt !== null ? { filename: receipt, plan: modelProof } : null,
          current, now: () => now().getTime(),
          screen: () => deps.ptyManager.peekTerminalText?.(taskId) ?? null, waitMs: deps.modelProofWaitMs,
        });
        if (!verified || !current()) {
          if (deps.ptyManager.get(taskId) === spawned) await deps.ptyManager.kill?.(taskId).catch(() => console.warn("[assistant-start] failed to close a model-unverified terminal"));
          return c.json({ error: "assistant_model_unverified" }, 409);
        }
        if (sendInitial) {
          const admission = modelProof && receipt ? promptAdmission(receipt, modelProof, () => now().getTime(), current, deps.modelProofWaitMs) : null;
          const sent = await dispatchInitialPrompt({
            store: deps.store, taskId, runId: claim.record.runId, current, prompt: plan.firstPromptLine,
            capped: admission ? {
              resume: mode === "resume",
              screen: () => deps.ptyManager.peekTerminalText?.(taskId) ?? null,
              verified: async () => {
                const row = await deps.store.refreshRowFromDisk(taskId);
                return row?.assistantSession?.runId === claim.record.runId && row.assistantSession.initialPrompt === "dispatching" &&
                  row.assistantSession.interruptedAt === undefined && row.sessionUuid === sessionUuid && await admission.ready();
              },
              accepted: admission.admitted,
            } : undefined,
            write: (data, onDone) => {
              inputReady = true;
              try {
                deps.ptyManager.write?.(taskId, data, "server", onDone, () => !current());
              } finally {
                inputReady = false;
              }
            },
          });
          if (!sent || !current()) {
            if (deps.ptyManager.get(taskId) === spawned) await deps.ptyManager.kill?.(taskId).catch(() => console.warn("[assistant-start] failed to close an incomplete launch"));
            return c.json({ error: "assistant_prompt_outcome_unknown" }, 409);
          }
        }
        inputReady = true;
      }
      console.info(`[assistant-start] started task ${taskId} for assistant ${plan.assistant} (${mode}, caller: ${caller})`);
      // The state is saved before the start now; `stateSaved` stays in the answer for WU 4A1's callers.
      return c.json({ started: true, taskId, assistant: plan.assistant, kind: plan.kind, caller, mode, stateSaved: true });
    } finally {
      inFlight.delete(taskId);
    }
  });

  return app;
}
