/*
 * route.ts — POST /api/external/assistant-work (FR-01.82): Leadwright's daemon
 * asks for a work session in a project. It starts a full session from text a
 * model wrote, so every step fails closed.
 *
 * Callers: the daemon token only. The browser is not served.
 *
 * Order: token, body, command template, key and digest; then, under the ledger
 * lock: a key seen before answers its task (never a second session), the stored
 * request and its approval, the project, the campaign or triage card, the
 * limits, and only then a task card, the ledger entry and the process. A start
 * that makes no process removes card, entry and campaign activation again. The
 * triage card is promoted after the lock, because that runs a slow tool.
 */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import { DAEMON_TOKEN_HEADER, type DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import { readWorkSnapshot } from "../../core/leadwright-work-state.js";
import type { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { findByIdempotencyKey } from "../../core/task-idempotency.js";
import type { runTriageCli } from "../../core/triage-cli-runner.js";
import { isSwFolder } from "./project-check.js";
import type { PtyManager } from "../../terminal/pty-manager.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import { launchBudgetOf } from "../assistant-start/model-proof.js";
import type { ClaudeExecutable } from "../assistant-start/claude-launch.js";
import { checkApproval } from "./approval-check.js";
import { expectedIdempotencyKey, MAX_BODY_BYTES, parseWorkBody, workDigest, type WorkBody } from "./body.js";
import { WORK_ERRORS, type WorkErrorCode } from "./errors.js";
import type { Ledger } from "./ledger.js";
import { limitProblem } from "./limits.js";
import { checkProject, type ProjectCheckDeps } from "./project-check.js";
import { promptProblem } from "./prompt-check.js";
import { refuse, startSession, type Outcome, type Promotion } from "./session-start.js";
import { cardProblem, holdCampaign, type CampaignLock, type HeldCampaign } from "./targets.js";
export const WORK_ROUTE = "/api/external/assistant-work";

export { LIMITS } from "./limits.js";

export type WorkStore = Pick<SdkSessionsStore, "create" | "patch" | "delete" | "persist" | "get" | "list" | "refreshRowFromDisk">;

export interface WorkRouteDeps extends ProjectCheckDeps {
  store: WorkStore;
  ptyManager: Pick<PtyManager, "get" | "spawn" | "kill"> & Partial<Pick<PtyManager, "preflight">>;
  verifyToken: (presented: string) => DaemonTokenCheck;
  claudeExecutable: () => ClaudeExecutable;
  ledger: Ledger;
  campaignLock: CampaignLock;
  promote: typeof runTriageCli;
  jsonlExistsOnDisk?: (sessionUuid: string) => Promise<boolean>;
  /** This server process. */
  owner: { pid: number; instance: string };
  pidAlive: (pid: number) => boolean;
  /** Task ids whose start is between card and process. */
  inFlight: Set<string>;
  /** Told about the spawned process, so its exit frees a running slot. */
  onSpawned: (process: object, key: string) => void;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
}

export function createWorkRouter(deps: WorkRouteDeps): Hono {
  const app = new Hono();
  const now = deps.now ?? (() => new Date());

  const limitOf = (assistant: string, folder: string): string | null =>
    limitProblem(deps.ledger.entries(), assistant, folder, {
      owner: deps.owner,
      pidAlive: deps.pidAlive,
      inFlight: deps.inFlight,
      program: (taskId) => deps.ptyManager.get(taskId)?.shell,
      cardDone: (taskId) => deps.store.get(taskId)?.state === "done",
      now: now().getTime(),
    });

  /** The answer for a key or a request that was used before; null when both are new. */
  const replay = async (body: WorkBody): Promise<Outcome | null> => {
    const entries = deps.ledger.entries();
    const sameRequest = (r: { assistant: string; requestId: string } | undefined) => r?.assistant === body.assistant && r.requestId === body.requestId;
    const entry = entries.find((e) => e.key === body.idempotencyKey);
    const card = entry === undefined ? findByIdempotencyKey(deps.store.list(), body.idempotencyKey) : ((await deps.store.refreshRowFromDisk(entry.taskId)) ?? deps.store.get(entry.taskId));
    if (entry === undefined && card === undefined) {
      // One session per request, whatever key it comes with (a request may get another approval item).
      const used = entries.some(sameRequest) || deps.store.list().some((t) => sameRequest(t.assistantWork));
      return used ? refuse("idempotency_conflict", "the request was already started under another key") : null;
    }
    const sha256 = entry?.sha256 ?? card?.assistantWork?.sha256;
    if (sha256 !== body.sha256) return refuse("idempotency_conflict", "the key was used for another command");
    if (card === undefined || card.assistantWork === undefined) return refuse("idempotency_conflict", "the card of this key is gone");
    const live = deps.ptyManager.get(card.taskId);
    const started =
      entry?.state === "started" || card.assistantWork.spawnedAt !== undefined ||
      (live !== undefined && isClaudeProgram(live.shell)) || ((await deps.jsonlExistsOnDisk?.(card.sessionUuid)) ?? false);
    if (!started) return refuse("start_failed", "an earlier start of this key did not finish; it is not started again");
    const { project, triageId, assistant } = card.assistantWork;
    return { ok: true, taskId: card.taskId, reused: true, ...(triageId === undefined ? {} : { promote: { projectRoot: project, triageId, assistant, taskId: card.taskId } }) };
  };

  /** What Leadwright's state, the project and the card say now. `ownTask`: the card of this very start. */
  const allowed = (body: WorkBody, ownTask?: string): { ok: true; folder: string; projectId: string } | Extract<Outcome, { ok: false }> => {
    const no = (error: WorkErrorCode, detail: string) => ({ ok: false as const, error, detail });
    const read = readWorkSnapshot(deps.leadsRoot, body.requestId);
    if (!read.ok) return no(read.reason === "absent" ? "request_not_found" : "start_failed", `leadwright.json is ${read.reason}`);
    const approval = checkApproval(body, read.snapshot);
    if (!approval.ok) return no(approval.error, approval.detail);
    const budget = launchBudgetOf(read.snapshot.assistants[body.assistant]);
    if (typeof budget.usd === "number") return no("limit_reached", budget.usd === 0
      ? "the assistant budget stops new starts"
      : "project work cannot verify this assistant’s capped launch model");
    const project = checkProject(body.project, body.assistant, read.snapshot, deps);
    if (!project.ok) return no(project.error, project.detail);
    // Triage cards and campaign records are 1.0 files.
    const sw = isSwFolder(deps.projects(), project.folder);
    if (sw && body.campaign !== undefined) return no("campaign_unavailable", "a Shipwright 2.0 project has no 1.0 campaigns");
    if (sw && body.triageId !== undefined) return no("triage_unavailable", "a Shipwright 2.0 project has no 1.0 triage cards");
    if (body.triageId !== undefined) {
      const problem = cardProblem(project.folder, body.triageId, approval.inInbox, deps.store.list().filter((t) => t.taskId !== ownTask));
      if (problem !== null) return no("triage_unavailable", problem);
    }
    return project;
  };

  const start = async (body: WorkBody): Promise<Outcome> => {
    const seen = await replay(body);
    if (seen !== null) return seen;
    const project = allowed(body);
    if (!project.ok) return project;
    const limit = limitOf(body.assistant, project.folder);
    if (limit !== null) return refuse("limit_reached", limit);
    const exe = deps.claudeExecutable();
    if (!exe.ok) return refuse("start_failed", exe.reason);
    let campaign: HeldCampaign | null = null;
    if (body.campaign !== undefined) {
      campaign = await holdCampaign(project.folder, body.campaign, deps.campaignLock, now().getTime());
      if (campaign === null) return refuse("campaign_unavailable", "the campaign is missing, complete or in use");
    }
    try {
      return await startSession(deps, {
        body, folder: project.folder, projectId: project.projectId, program: exe.file, campaign,
        recheck: (taskId) => {
          const again = allowed(body, taskId);
          return again.ok ? null : again;
        },
      });
    } finally {
      await campaign?.release();
    }
  };

  /** Best effort: the card's task link already stops a second pickup, and a replay tries again. */
  const promote = async (p: Promotion): Promise<void> => {
    if (isSwFolder(deps.projects(), p.projectRoot)) return; // switched to 2.0 since: no 1.0 triage write
    try {
      const result = await deps.promote({ projectRoot: p.projectRoot, operation: "promote", itemId: p.triageId, args: [`--task-ref=EXT:${p.taskId}`, `--reason=Work session started for assistant ${p.assistant}`] });
      if (result.kind !== "ok" && result.kind !== "precondition") console.warn(`[assistant-work] triage card ${p.triageId} not promoted (${result.kind})`);
    } catch (err) {
      console.warn(`[assistant-work] triage card ${p.triageId} not promoted: ${(err as Error).message}`);
    }
  };
  app.post(
    WORK_ROUTE,
    async (c, next) => {
      const presented = c.req.header(DAEMON_TOKEN_HEADER);
      const check = presented === undefined ? null : deps.verifyToken(presented);
      if (check === null || !check.ok) {
        // The reason may name the token file and the account: server log only.
        if (check !== null) console.warn(`[assistant-work] daemon token refused (${check.reason}): ${check.message}`);
        return c.json({ error: "daemon_token_refused" }, WORK_ERRORS.daemon_token_refused);
      }
      await next();
    },
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: "digest_mismatch" }, WORK_ERRORS.digest_mismatch) }),
    async (c) => {
      const answer = (error: WorkErrorCode, detail: string) => {
        console.warn(`[assistant-work] refused (${error}): ${detail}`);
        return c.json({ error }, WORK_ERRORS[error]);
      };
      const body = parseWorkBody(await c.req.json().catch(() => null));
      if (body === null) return answer("digest_mismatch", "the body is not the published shape");
      const problem = promptProblem(body);
      if (problem !== null) return answer("digest_mismatch", `the command is refused: ${problem}`);
      if (body.idempotencyKey !== expectedIdempotencyKey(body)) return answer("idempotency_conflict", "the key is not the one of this request");
      if (workDigest(body.kind, body.project, body.prompt) !== body.sha256) return answer("digest_mismatch", "the digest does not match");
      let outcome: Outcome;
      try {
        outcome = await deps.ledger.locked(() => start(body));
      } catch (err) {
        return answer("start_failed", (err as Error).message);
      }
      if (!outcome.ok) return answer(outcome.error, outcome.detail);
      if (outcome.promote !== undefined) await promote(outcome.promote);
      console.info(`[assistant-work] ${outcome.reused ? "already started" : "started"} task ${outcome.taskId} for assistant ${body.assistant} (${body.kind})`);
      return c.json({ started: true, taskId: outcome.taskId, ...(outcome.reused ? { reused: true } : {}) });
    },
  );

  return app;
}
