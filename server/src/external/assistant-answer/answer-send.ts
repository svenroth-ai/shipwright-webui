/*
 * answer-send.ts - the last steps of an answer, run inside the route's ONE synchronous block: the brakes, the item's
 * `writing` mark, the audit line and the terminal write (split out of answer-route.ts; the order is unchanged).
 */
import { sha256Hex } from "./answer-item-check.js";
import { brakeHit, type SentRecord } from "./answer-audit.js";
import type { AnswerRouteDeps } from "./answer-route.js";
import type { AnswerBytes } from "./answer-text.js";
import type { AnswerRequest, Decision } from "./answer-types.js";

export function auditAndWrite(
  deps: Pick<AnswerRouteDeps, "audit" | "items" | "ptyManager">,
  now: () => number,
  req: AnswerRequest,
  taskId: string,
  at: string,
  keys: string[],
  record: Omit<SentRecord, "writtenHash">,
  bytes: AnswerBytes,
  menuToolUseId: string | null,
): Decision {
    let records;
    try {
      records = deps.audit.read();
    } catch (err) {
      console.warn(`[assistant-answer] audit unreadable: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
      return { ok: false, audit: true };
    }
    const brake = brakeHit(records, taskId, keys, now());
    if (brake !== null) return { ok: false, reason: brake };
    const full: SentRecord = { ...record, writtenHash: bytes.writtenHash };
    // The approved item is spent BEFORE anything is written (`writing`): a crash from here on is `send_indeterminate`, never a second write.
    if (req.itemId !== undefined) {
      try {
        deps.items.markWriting(req.itemId, { taskId, assistant: req.assistant, turnRef: req.turnRef, answerSha256: sha256Hex(req.answer) }, at);
      } catch (err) {
        console.warn(`[assistant-answer] item not marked, nothing sent: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
        return { ok: false, audit: true };
      }
    }
    try {
      deps.audit.append(full);
    } catch (err) {
      console.warn(`[assistant-answer] audit not written, nothing sent: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
      if (req.itemId !== undefined) {
        try {
          deps.items.release(req.itemId, at); // nothing was written: the item is unused again (when this fails too it stays `writing`: fail-safe)
        } catch {}
      }
      return { ok: false, audit: true };
    }
    // Over one chunk the write runs over several ticks and its failures arrive in the callback, not as a throw (WU 12).
    let settle: (err?: Error) => void = () => undefined;
    const written = new Promise<Error | undefined>((resolve) => (settle = resolve));
    const abort = { on: false }; // set when the route gives up: no further chunk (a late CR would double the answer)
    try {
      deps.ptyManager.write(taskId, bytes.bytes, "server", (err) => settle(err), () => abort.on);
    } catch (err) {
      // The audit line stays: the slot is spent (fail-safe), and the 503 tells the daemon nothing may be assumed sent.
      console.warn(`[assistant-answer] task ${taskId}: pty write failed: ${(err as Error).message}`);
      try {
        deps.audit.append({ v: 1, event: "landed", at: new Date(now()).toISOString(), taskId, turnRef: req.turnRef, landed: false });
      } catch {
        /* the sent line alone still spends the slot */
      }
      return { ok: false, writeFailed: true };
    }
    return { ok: true, bytes, record: full, menuToolUseId, written, abort };
}
