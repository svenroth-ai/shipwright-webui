/*
 * wiring.ts — builds the assistant start route and the terminal ownership
 * gate from the server's singletons (assistant-sessions WU 4A1). Called once
 * by `external-routes-wiring.ts`.
 *
 *   - Installs the pty create gate: no shell pty is created for an
 *     assistant's task (WS attach, prewarm, paste-image), see
 *     terminal/pty-create-gate.ts and assistant-task.ts.
 *   - Returns the launch route's refusal check (`launchRefusal`): the
 *     ordinary launch never types a command for an assistant's task.
 *   - Returns the start router, with the operator-route guard built on the
 *     SAME TrustedOriginPolicy object the CORS middleware uses, its audit in
 *     the WebUI's data folder, after the org write guard.
 *   - Returns that one operator-route guard (WU 14A), so every other
 *     operator route (the Org page's restore) shares the same policy and
 *     the same audit file instead of opening a second sink on it.
 *
 * When the policy trusts any Origin (HONO_HOST, or the `open` network
 * profile) the operator-route guard reduces to "an Origin is present" plus the Sec-Fetch-Site check; that
 * is logged once here, at startup (WU B2 carry-over).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import { verifyDaemonToken } from "../../core/leadwright-daemon-token.js";
import { readLeadwrightState } from "../../core/leadwright-state-reader.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { createOperatorRouteGuard, fileOperatorRouteAudit, type OperatorRouteAuditSink } from "../../lib/operator-route-guard.js";
import type { TrustedOriginPolicy } from "../../lib/resolveTrustedOrigins.js";
import { orgWriteGuard } from "../../routes/org-write-guard.js";
import type { PtyManager } from "../../terminal/pty-manager.js";
import type { MiddlewareHandler } from "hono";
import { classifyAssistantTask, shellRefusalFor, type ReadStateFn } from "./assistant-task.js";
import { resolveClaudeExecutable } from "./claude-launch.js";
import { createStartAuth } from "./start-auth.js";
import { createStartRouter, type StartStore } from "./start-route.js";
import { createTaskClaimOnDisk, type TaskClaimFields } from "./task-claim-on-disk.js";

/** The checkout this server runs from: server/{src,dist}/external/assistant-start -> four levels up. */
export const WEBUI_CHECKOUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

export interface AssistantStartWiringDeps {
  store: StartStore & { get(taskId: string): ExternalTask | undefined };
  ptyManager: PtyManager;
  policy: TrustedOriginPolicy;
  /** The WebUI's data folder (`config.registryDir`): audit file, task list. */
  dataDir: string;
  leadsRoot: string;
  leadwrightCheckoutRoot: string | undefined;
  jsonlExistsOnDisk?: (sessionUuid: string) => Promise<boolean>;
  readState?: ReadStateFn;
  audit?: OperatorRouteAuditSink;
  /** The claim fields on disk (default: read from `<dataDir>/sdk-sessions.json`). */
  claimOnDisk?: (taskId: string) => TaskClaimFields | null | undefined;
}

export interface AssistantStartWiring {
  router: ReturnType<typeof createStartRouter>;
  /** 409 code for the ordinary launch: an assistant's task, or a claimed task while Leadwright's state is unusable. */
  launchRefusal: (task: ExternalTask) => string | null;
  /** The operator-route guard the start route uses; mounted by every other operator route (WU 14A). */
  operatorRouteGuard: MiddlewareHandler;
}

export function wireAssistantStart(deps: AssistantStartWiringDeps): AssistantStartWiring {
  const readState = deps.readState ?? ((root: string) => readLeadwrightState(root));
  const verdictOf = (task: TaskClaimFields) => classifyAssistantTask(task, deps.leadsRoot, readState);

  // The in-memory row is stale until a refresh: a claim the daemon just wrote is on disk only.
  const claimOnDisk = deps.claimOnDisk ?? createTaskClaimOnDisk(path.join(deps.dataDir, "sdk-sessions.json"));
  deps.ptyManager.setCreateGate((taskId) => {
    const task = deps.store.get(taskId);
    if (task === undefined) return null;
    const fromMemory = shellRefusalFor(verdictOf(task));
    if (fromMemory !== null) return fromMemory;
    const disk = claimOnDisk(taskId);
    if (disk === undefined) {
      // The task list cannot be read: a shell only when Leadwright is not set up at all; a broken leadwright.json is not "absent".
      const state = readState(deps.leadsRoot);
      return !state.ok && state.reason === "absent" ? null : "the task list cannot be read right now; an assistant's task gets no plain shell";
    }
    return disk === null ? null : shellRefusalFor(verdictOf(disk));
  });

  if (deps.policy.mode === "any") {
    console.warn("[assistant-start] the trusted-origin policy accepts any Origin (HONO_HOST or the open network profile): the operator-route guard of the start route checks only that an Origin is present and Sec-Fetch-Site is absent or same-origin");
  }
  const operatorRouteGuard = createOperatorRouteGuard({ policy: deps.policy, audit: deps.audit ?? fileOperatorRouteAudit(deps.dataDir) });
  const auth = createStartAuth({
    verifyToken: (presented) => verifyDaemonToken(presented),
    browserGuards: [orgWriteGuard, operatorRouteGuard],
  });
  const router = createStartRouter({
    store: deps.store,
    ptyManager: deps.ptyManager,
    auth,
    leadsRoot: deps.leadsRoot,
    leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot,
    webuiCheckout: WEBUI_CHECKOUT,
    sdkSessionsPath: path.join(deps.dataDir, "sdk-sessions.json"),
    readState,
    claudeExecutable: () => resolveClaudeExecutable(),
    jsonlExistsOnDisk: deps.jsonlExistsOnDisk,
  });
  const launchRefusal = (task: ExternalTask): string | null => {
    const kind = verdictOf(task).kind;
    return kind === "assistant" ? "assistant_task_uses_start_route" : kind === "unknown" ? "leadwright_state_unusable" : null;
  };
  return { router, launchRefusal, operatorRouteGuard };
}
