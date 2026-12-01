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
 *   session_already_exists (a transcript exists: resuming an assistant's
 *   session is not built yet, brief 4b) · 409 folder_untrusted (spike 1:
 *   Claude Code's trust dialog would wait with "No, exit" preselected) · 503
 *   leadwright_not_configured · 503 claude_cli_unusable · the CLI client's own
 *   answers (403 denied, 404 not found, 409 leadwright_config_mismatch, 502
 *   ...) · 409 launch_spec_refused · 409 claim_changed (the claim moved while
 *   Leadwright answered).
 *
 * After the start the task is `awaiting_external_start` with `launchedAt`, as
 * after an ordinary launch; liveness ("waiting for you", "did not start") and
 * the reaper are WU 4A2.
 */
import { realpathSync } from "node:fs";
import path from "node:path";
import { Hono, type MiddlewareHandler } from "hono";

import { checkLeadwrightCliContract, leadwrightCliEntry, runLeadwrightCli, type RunLeadwrightCliOptions } from "../../core/leadwright-cli-client.js";
import { checkLeadwrightConfigAgreement, configMismatchLog, leadwrightChildEnv } from "../../core/leadwright-cli-env.js";
import { leadwrightCliHttp } from "../../core/leadwright-cli-http.js";
import { DAEMON_TOKEN_HEADER } from "../../core/leadwright-daemon-token.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { PtySpawnFailedError, type PtyManager } from "../../terminal/pty-manager.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import type { ReadStateFn } from "./assistant-task.js";
import { claudeArgv, claudeEnv, type ClaudeExecutable } from "./claude-launch.js";
import { checkFolderTrust, type FolderTrust } from "./folder-trust.js";
import { ASSISTANT_ID_RE, checkLaunchSpec, type LaunchSpecFsDeps } from "./launch-spec-check.js";
import { startCallerOf } from "./start-auth.js";

export const START_ROUTE = "/api/external/tasks/:id/start-in-terminal";

export interface StartStore {
  get(taskId: string): ExternalTask | undefined;
  refreshRowFromDisk(taskId: string): Promise<ExternalTask | undefined>;
  patch(taskId: string, patch: Partial<ExternalTask>): ExternalTask | undefined;
  persist(): Promise<void>;
}

export interface StartRouteDeps {
  store: StartStore;
  ptyManager: Pick<PtyManager, "get" | "spawn">;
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
}

export function createStartRouter(deps: StartRouteDeps): Hono {
  const app = new Hono();
  const inFlight = new Set<string>();
  const runCli = deps.runCli ?? runLeadwrightCli;
  const checkContract = deps.checkContract ?? checkLeadwrightCliContract;
  const trustOf = deps.folderTrust ?? ((folder: string) => checkFolderTrust(folder));
  // A shell opened before the claim is the operator's: never killed here (plan review).
  const liveTerminal = (taskId: string) => {
    const live = deps.ptyManager.get(taskId);
    if (live === undefined) return null;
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
    const caller = startCallerOf(c.req.header(DAEMON_TOKEN_HEADER));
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
      const claimedBy = task.claimedBy;
      if (claimedBy === undefined) return c.json({ error: "task_not_claimed" }, 409);
      if (!ASSISTANT_ID_RE.test(claimedBy) || !Object.hasOwn(state.state.assistants ?? {}, claimedBy)) {
        return c.json({ error: "claimed_by_non_assistant", message: "the task is claimed by someone who is not one of Leadwright's assistants" }, 409);
      }
      const running = liveTerminal(taskId);
      if (running !== null) return c.json(running, 409);
      if (await deps.jsonlExistsOnDisk?.(task.sessionUuid)) {
        return c.json({ error: "session_already_exists", message: "this task already has a session; resuming an assistant's session is not supported yet" }, 409);
      }
      // Before Leadwright writes any guard file: the trust dialog would stop the session anyway.
      const trust = trusted(path.join(deps.leadsRoot, claimedBy, "work"));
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
      const contract = await checkContract(deps.leadwrightCheckoutRoot, options);
      if (contract.kind !== "ok") {
        const http = leadwrightCliHttp(contract);
        return c.json(http.body, http.status);
      }
      const outcome = await runCli(deps.leadwrightCheckoutRoot, ["task-launch-spec", taskId, "--webui-checkout", deps.webuiCheckout], options);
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
      const expectation = { taskId, claimedBy, leadsRoot: deps.leadsRoot, leadwrightCli: leadwrightCliEntry(deps.leadwrightCheckoutRoot), configPath: agreement.configPath };
      const checked = await checkLaunchSpec(outcome.reply, expectation, deps.specFs);
      if (!checked.ok) {
        // The problem names local paths: server log only.
        console.warn(`[assistant-start] launch spec for ${taskId} refused: ${checked.problem}`);
        return c.json({ error: "launch_spec_refused" }, 409);
      }
      const plan = checked.plan;

      // The claim may have moved while Leadwright answered (about a second on Windows, spike 6a).
      const again = await deps.store.refreshRowFromDisk(taskId);
      if (again?.claimedBy !== plan.assistant) return c.json({ error: "claim_changed" }, 409);
      const late = liveTerminal(taskId);
      if (late !== null) return c.json(late, 409);

      let argv: string[];
      try {
        argv = claudeArgv(plan, task.sessionUuid, task.title);
      } catch (err) {
        console.warn(`[assistant-start] argv for ${taskId} refused: ${(err as Error).message}`);
        return c.json({ error: "launch_spec_refused" }, 409);
      }
      try {
        // `claude` runs Claude Code itself with an argv array: no shell is started and none parses anything.
        deps.ptyManager.spawn(taskId, { cwd: plan.cwd, claude: { program: exe.file, args: argv }, env: claudeEnv(plan, process.env, agreement.configPath) });
      } catch (err) {
        if (err instanceof PtySpawnFailedError && err.isLikelyCwdError) {
          console.warn(`[assistant-start] ${err.message}`);
          return c.json({ error: "task_cwd_unusable" }, 409);
        }
        console.warn(`[assistant-start] spawn failed for ${taskId}: ${(err as Error).message}`);
        return c.json({ error: "pty_spawn_failed" }, 500);
      }
      // The session runs from here on: a failed save never kills it (that would lose the
      // operator's work); the answer says so and the next save or refresh catches up.
      let stateSaved = true;
      try {
        deps.store.patch(taskId, { state: "awaiting_external_start", launchedAt: (deps.now ?? (() => new Date()))().toISOString() });
        await deps.store.persist();
      } catch (err) {
        stateSaved = false;
        console.warn(`[assistant-start] task ${taskId} started but its state was not saved: ${(err as Error).message}`);
      }
      console.info(`[assistant-start] started task ${taskId} for assistant ${plan.assistant} (caller: ${caller})`);
      return c.json({ started: true, taskId, assistant: plan.assistant, kind: plan.kind, caller, stateSaved });
    } finally {
      inFlight.delete(taskId);
    }
  });

  return app;
}
