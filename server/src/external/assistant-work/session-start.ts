/*
 * session-start.ts — card, ledger entry, process (FR-01.82). Called under the
 * ledger lock, after every check passed.
 *
 * The card and a `reserved` entry are saved before the process exists. Right
 * before the spawn, with nothing awaited in between, the approval, the project
 * and the triage card are read again: any of them may have changed while a lock
 * or the task list was waited for. A start that makes no process removes card,
 * entry and campaign activation; one whose process cannot be ended keeps them,
 * so the request is never started a second time.
 */
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import type { AssistantWorkRecord } from "../../core/task-assistant-work.js";
import { idempotencyBodyHash } from "../../core/task-idempotency.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import type { WorkBody } from "./body.js";
import type { WorkErrorCode } from "./errors.js";
import { workArgv, workEnv } from "./launch.js";
import type { LedgerEntry } from "./ledger.js";
import { isOwnRealFolder } from "./project-check.js";
import type { WorkRouteDeps } from "./route.js";
import type { HeldCampaign } from "./targets.js";
import { chatSessionRefusal } from "../../chat/chat-registry.js";

export interface Promotion {
  projectRoot: string;
  triageId: string;
  assistant: string;
  taskId: string;
}

export type Outcome =
  | { ok: true; taskId: string; reused?: true; promote?: Promotion }
  | { ok: false; error: WorkErrorCode; detail: string };

export const refuse = (error: WorkErrorCode, detail: string): Outcome => ({ ok: false, error, detail });

export interface SessionStart {
  body: WorkBody;
  folder: string;
  projectId: string;
  program: string;
  campaign: HeldCampaign | null;
  /** The state checks again, synchronous; null when the start is still allowed. */
  recheck: (taskId: string) => Outcome | null;
}

export async function startSession(deps: WorkRouteDeps, { body, folder, projectId, program, campaign, recheck }: SessionStart): Promise<Outcome> {
  const now = deps.now ?? (() => new Date());
  const at = now().toISOString();
  const record: AssistantWorkRecord = {
    assistant: body.assistant,
    requestId: body.requestId,
    ...(body.itemId === null ? {} : { itemId: body.itemId }),
    kind: body.kind,
    project: folder,
    sha256: body.sha256,
    ...(body.campaign === undefined ? {} : { campaign: body.campaign }),
    ...(body.triageId === undefined ? {} : { triageId: body.triageId }),
    startedAt: at,
    owner: deps.owner,
  };
  const task = deps.store.create({ title: body.title, cwd: folder, projectId, description: body.prompt });
  const taskId = task.taskId;
  deps.inFlight.add(taskId);
  const entry: LedgerEntry = { key: body.idempotencyKey, assistant: body.assistant, requestId: body.requestId, project: folder, sha256: body.sha256, taskId, at, state: "reserved", owner: deps.owner };

  const takeBack = async (): Promise<void> => {
    campaign?.revert();
    deps.store.delete(taskId);
    try {
      await deps.store.persist();
      deps.ledger.remove(body.idempotencyKey);
    } catch (err) {
      // The key stays reserved: better never started again than started twice.
      console.warn(`[assistant-work] task ${taskId}: failed start not fully taken back: ${(err as Error).message}`);
    }
  };

  try {
    let argv: string[];
    try {
      argv = workArgv(task.sessionUuid, body.title, body.prompt);
      deps.store.patch(taskId, {
        state: "awaiting_external_start",
        launchedAt: at,
        idempotencyKey: body.idempotencyKey,
        idempotencyBodyHash: idempotencyBodyHash({ ...body }),
        assistantWork: record,
        ...(body.triageId === undefined ? {} : { fixNowForTriageId: body.triageId }),
      });
      deps.ledger.put(entry);
      await deps.store.persist();
      campaign?.activate();
      await deps.store.refreshRowFromDisk(taskId);
    } catch (err) {
      await takeBack();
      return refuse("start_failed", `not recorded: ${(err as Error).message}`);
    }

    try {
      await deps.ptyManager.preflight?.(taskId); // the PTY host may hold an unknown inventory: resolve it before the spawn
    } catch (err) {
      await takeBack();
      return refuse("start_failed", (err as Error).message);
    }

    // No await from here to the spawn: nothing can close the card, take the terminal or change the approval in between.
    const card: ExternalTask | undefined = deps.store.get(taskId);
    let refused: Outcome | null =
      card === undefined || card.state === "done" ? refuse("start_failed", "the card was closed or deleted") :
      deps.ptyManager.get(taskId) !== undefined || chatSessionRefusal(taskId) !== null ? refuse("start_failed", "the card already has a terminal or a chat") :
      !isOwnRealFolder(folder) ? refuse("project_not_allowed", "the project folder changed") :
      deps.ledger.lockLost() ? refuse("start_failed", "the ledger lock was lost") : recheck(taskId);
    if (refused === null) {
      try {
        const child = deps.ptyManager.spawn(taskId, { cwd: folder, claude: { program, args: argv }, env: workEnv(deps.env ?? process.env) });
        if (isClaudeProgram(child.shell)) deps.onSpawned(child, body.idempotencyKey);
        else refused = refuse("start_failed", "the terminal runs something else");
      } catch (err) {
        refused = refuse("start_failed", `spawn failed: ${(err as Error).message}`);
      }
    }
    if (refused !== null) {
      // A process that came up although the spawn failed is ended: an error answer means no session.
      const left = deps.ptyManager.get(taskId);
      if (left !== undefined && isClaudeProgram(left.shell)) {
        let ended = true;
        try {
          await deps.ptyManager.kill(taskId);
        } catch {
          ended = false;
        }
        if (!ended || deps.ptyManager.get(taskId) !== undefined) {
          console.warn(`[assistant-work] task ${taskId}: a process of a failed start could not be ended; end it on the card`);
          return refuse("start_failed", "a process could not be ended; this request is not started again");
        }
      }
      await takeBack();
      return refused;
    }

    try {
      deps.ledger.put({ ...entry, state: "started" });
      deps.store.patch(taskId, { assistantWork: { ...record, spawnedAt: now().toISOString() } });
      await deps.store.persist();
    } catch (err) {
      // The session runs; the live terminal and the ledger entry still stop a second start.
      console.warn(`[assistant-work] task ${taskId}: started, but not fully recorded: ${(err as Error).message}`);
    }
    return { ok: true, taskId, ...(body.triageId === undefined ? {} : { promote: { projectRoot: folder, triageId: body.triageId, assistant: body.assistant, taskId } }) };
  } finally {
    deps.inFlight.delete(taskId);
  }
}
