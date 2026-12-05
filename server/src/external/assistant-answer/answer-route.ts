/*
 * answer-route.ts — POST /api/external/tasks/:id/answer: a watcher answers a
 * watched session (assistant-sessions WU 11, brief 4a, 5c; AS-6; spike WU S
 * verdicts, binding). Contract: contracts/answer.contract.json (LW 12 vendors it).
 *
 * Caller: Leadwright's daemon only, with its token (`x-leadwright-daemon-token`,
 * verified against daemon.token on every call). No browser path: the
 * operator answers in the terminal. Messages between assistants never use
 * this route (brief 2b.5).
 *
 * Who may answer: the assistant `watchedBy[taskId]` names in leadwright.json
 * (set only by `leadwright watch set`, operator only), active and in stage
 * `acts` (brief 3a). Presence gating as the start route: no leadwright.json
 * is 404 leadwright_not_set_up, a broken one 503.
 *
 * Before anything is written (each refusal 409 `answer_refused` with a
 * `reason`, nothing written):
 *   - a Claude Code terminal of the task runs in this server;
 *   - the operator typed nothing into it within TYPING_WINDOW_MS;
 *   - `turnRef` still names where the transcript stands (transcript-turn.ts)
 *     and no other tool is pending there (tool_pending);
 *   - the screen shows no trust dialog and no permission prompt, and its
 *     mirror is readable;
 *   - a pending AskUserQuestion is answered only as one raw digit, only for a
 *     single-question single-select menu that is on screen with that option,
 *     and only when the answer equals an option label; free text only when
 *     no menu is open and the input box is visibly empty (input_not_empty);
 *   - the brakes of answer-audit.ts (one per turn under any of its names,
 *     three per session per hour) from the route's OWN audit.
 * The watch, turn, typing, screen and brake checks are repeated in ONE synchronous
 * block together with the audit append and the pty write, under a per-task
 * lock: no keystroke, transcript line or second request can land between the
 * last check and the write.
 *
 * After a menu answer the route waits up to `landTimeoutMs` for the
 * question's `tool_result` in the transcript and reports `landed`; it never
 * writes again (doubt review on the spike: no blind retry).
 *
 * GET /api/external/tasks/:id/answers: the task's sent answers, one line each,
 * for its Mission activity. Without leadwright.json it answers an empty list.
 */
import { Hono } from "hono";

import { DAEMON_TOKEN_HEADER, type DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import type { PtyManager } from "../../terminal/pty-manager.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import type { ReadStateFn } from "../assistant-start/assistant-task.js";
import { ASSISTANT_ID_RE } from "../assistant-start/launch-spec-check.js";
import { itemRefusal, sha256Hex } from "./answer-item-check.js";
import type { AnswerItemStore, StoredResult } from "./answer-items.js";
import { PREVIEW_CHARS, answerLinesFor, brakeHit, type AnswerAudit, type SentRecord } from "./answer-audit.js";
import { focusOnOption, optionOnScreen, readScreen } from "./answer-screen.js";
import { REFUSAL_MESSAGES as MESSAGES, type AnswerRefusal } from "./answer-reasons.js";
import { MAX_ANSWER_CHARS, PASTE_END, quoteOriginLines, menuAnswerBytes, sanitiseAnswer, textAnswerBytes, type AnswerBytes } from "./answer-text.js";
import { questionAnswered, readTurn, turnKeys, turnMatches, type TranscriptFs } from "./transcript-turn.js";

/** The version of contracts/answer.contract.json; 2 since wake-session WU 5 (itemId, `result`, the item refusals, send_indeterminate). */
export const ANSWER_CONTRACT_VERSION = 2;
export const ANSWER_ROUTE = "/api/external/tasks/:id/answer";
export const ANSWER_LINES_ROUTE = "/api/external/tasks/:id/answers";
/** "The operator is typing": input into the terminal within this window. */
export const TYPING_WINDOW_MS = 30_000;
export const LAND_TIMEOUT_MS = 15_000;
const LAND_POLL_MS = 500;
/** How long the route waits for a chunked free-text write to finish before it reports `answer_write_failed`. */
export const WRITE_DONE_MAX_MS = 30_000;
const MAX_BODY_CHARS = 64 * 1024;
const TURN_REF_RE = /^[A-Za-z0-9_-]{1,128}$/;
/** Leadwright's record key pattern (an item id). */
const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const INDETERMINATE_MESSAGE = "an earlier send of this item was started and never finished; it may or may not have reached the terminal, and nothing is written again";

export { ANSWER_REFUSAL_REASONS } from "./answer-reasons.js";

export interface AnswerRouteDeps {
  store: { get(taskId: string): ExternalTask | undefined };
  ptyManager: Pick<PtyManager, "get" | "write" | "lastInputAt" | "writeIdle" | "peekTerminalText">;
  leadsRoot: string;
  readState: ReadStateFn;
  verifyToken: (presented: string) => DaemonTokenCheck;
  /** The transcript file of a session, or null when there is none. */
  transcriptPath: (sessionUuid: string) => Promise<string | null>;
  audit: AnswerAudit;
  /** The used approved items (answer-items.ts): written BEFORE a terminal write, so an item is sent at most once. */
  items: AnswerItemStore;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  landTimeoutMs?: number;
  transcriptFs?: TranscriptFs;
}

interface AnswerRequest {
  assistant: string;
  turnRef: string;
  answer: string;
  /** The approved `watcher_answer` item this answer is for; required for a watcher in stage proposes. */
  itemId?: string;
}

function parseRequest(raw: string): AnswerRequest | string {
  if (raw.length > MAX_BODY_CHARS) return "body too large";
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "body is not JSON";
  }
  const b = v as Partial<Record<keyof AnswerRequest, unknown>> | null;
  if (typeof b !== "object" || b === null || Array.isArray(b)) return "body is not an object";
  if (typeof b.assistant !== "string" || !ASSISTANT_ID_RE.test(b.assistant)) return "assistant";
  if (typeof b.turnRef !== "string" || !TURN_REF_RE.test(b.turnRef)) return "turnRef";
  if (typeof b.answer !== "string") return "answer";
  if (b.itemId !== undefined && (typeof b.itemId !== "string" || !ITEM_ID_RE.test(b.itemId))) return "itemId";
  return { assistant: b.assistant, turnRef: b.turnRef, answer: b.answer, ...(b.itemId === undefined ? {} : { itemId: b.itemId }) };
}

type Decision = { ok: true; bytes: AnswerBytes; record: SentRecord; menuToolUseId: string | null; written: Promise<Error | undefined>; abort: { on: boolean } } | { ok: false; reason: AnswerRefusal } | { ok: false; audit: true } | { ok: false; writeFailed: true } | { ok: false; gateFail: { body: Record<string, string>; status: 404 | 503 } };
type Gate = { ok: false; status: 404 | 503; body: Record<string, string> } | { ok: false; reason: AnswerRefusal } | { ok: true; name: string };

export function registerAnswerRoutes(app: Hono, deps: AnswerRouteDeps): void {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => void setTimeout(r, ms).unref?.())); // unref: a lost race's timer never holds the process open
  const landTimeoutMs = deps.landTimeoutMs ?? LAND_TIMEOUT_MS;
  const inFlight = new Set<string>();
  /** Approved items this server is writing right now (a `writing` mark with no entry here is a crash's leftover). */
  const activeItems = new Set<string>();
  const typing = (taskId: string): boolean => {
    const at = deps.ptyManager.lastInputAt(taskId);
    return at !== null && now() - at < TYPING_WINDOW_MS;
  };

  /** Who may answer, from leadwright.json and the task row. Synchronous (readState is cached), so it runs again right before the write. */
  function gate(task: ExternalTask, req: AnswerRequest): Gate {
    const state = deps.readState(deps.leadsRoot);
    if (!state.ok) return state.reason === "absent" ? { ok: false, body: { error: "leadwright_not_set_up" }, status: 404 } : { ok: false, body: { error: "leadwright_state_unusable", reason: state.reason }, status: 503 };
    if (state.state.watchedByInvalid !== undefined) return { ok: false, body: { error: "leadwright_state_unusable", reason: "watched_by_invalid" }, status: 503 };
    const watch = state.state.watchedBy && Object.hasOwn(state.state.watchedBy, task.taskId) ? state.state.watchedBy[task.taskId] : undefined;
    if (watch === undefined || watch.assistant !== req.assistant) return { ok: false, reason: "not_watched" };
    const record = state.state.assistants && Object.hasOwn(state.state.assistants, req.assistant) ? state.state.assistants[req.assistant] : undefined;
    if (record === undefined || record.status !== "active") return { ok: false, reason: "assistant_not_active" };
    // A proposing watcher sends only what the operator approved (WU 5): its request names the item. Any request that
    // names one is checked against it, in stage acts too.
    if (record.stage === "proposes" && req.itemId === undefined) return { ok: false, reason: "item_required" };
    if (record.stage !== "acts" && record.stage !== "proposes") return { ok: false, reason: "assistant_not_acting" };
    if (task.state === "done") return { ok: false, reason: "task_done" };
    if (req.itemId !== undefined) {
      if (state.state.itemsInvalid !== undefined) return { ok: false, body: { error: "leadwright_state_unusable", reason: "items_invalid" }, status: 503 };
      const item = state.state.items && Object.hasOwn(state.state.items, req.itemId) ? state.state.items[req.itemId] : undefined;
      const refusal = itemRefusal(item, { assistant: req.assistant, taskId: task.taskId, turnRef: req.turnRef, answer: req.answer });
      if (refusal !== null) return { ok: false, reason: refusal };
    }
    return { ok: true, name: typeof record.name === "string" && record.name.trim() !== "" ? record.name : req.assistant };
  }

  /** The last checks, the audit line and the write: synchronous, so nothing lands in between. */
  function decideAndWrite(taskAtStart: ExternalTask, req: AnswerRequest, ptyMeta: object, transcript: string): Decision {
    const taskId = taskAtStart.taskId;
    const task = deps.store.get(taskId) ?? taskAtStart;
    const who = gate(task, req); // the watch, the assistant's stage or the task may have changed during the await
    if (!who.ok) return "reason" in who ? { ok: false, reason: who.reason } : { ok: false, gateFail: { body: who.body, status: who.status } };
    const name = who.name;
    if (deps.ptyManager.get(taskId) !== ptyMeta) return { ok: false, reason: "no_session" };
    const turn = readTurn(transcript, deps.transcriptFs);
    if (!turn.ok) return { ok: false, reason: turn.reason === "partial_line" ? "turn_moved" : "transcript_unreadable" };
    if (!turnMatches(turn, req.turnRef)) return { ok: false, reason: "turn_moved" };
    if (turn.toolPending) return { ok: false, reason: "tool_pending" };
    if (typing(taskId)) return { ok: false, reason: "typing" };
    if (!deps.ptyManager.writeIdle(taskId)) return { ok: false, reason: "pty_busy" };
    const screen = readScreen(deps.ptyManager.peekTerminalText(taskId));
    if (screen.kind === "unavailable") return { ok: false, reason: "screen_unavailable" };
    if (screen.kind === "trust_dialog" || screen.kind === "permission_prompt") return { ok: false, reason: screen.kind };
    if (screen.kind === "busy") return { ok: false, reason: "session_busy" };

    let bytes: AnswerBytes;
    let record: Omit<SentRecord, "writtenHash">;
    const at = new Date(now()).toISOString();
    const keys = turnKeys(turn);
    const base = { v: 1 as const, event: "sent" as const, at, taskId, sessionUuid: task.sessionUuid, assistant: req.assistant, turnRef: req.turnRef, turnKeys: keys };
    if (turn.pending !== null) {
      const [question, ...more] = turn.pending.questions;
      if (question === undefined || more.length > 0) return { ok: false, reason: "multi_question" };
      if (question.multiSelect) return { ok: false, reason: "multi_select" };
      const index = question.options.indexOf(req.answer.trim());
      if (index < 0 || index > 8) return { ok: false, reason: "not_an_option" };
      if (screen.kind !== "menu" || screen.block === null || !optionOnScreen(screen.block, index + 1, question.options[index], question.question)) return { ok: false, reason: "menu_not_on_screen" };
      if (!focusOnOption(screen.block, question.options.length)) return { ok: false, reason: "menu_input_active" };
      bytes = menuAnswerBytes(index + 1);
      record = { ...base, kind: "menu", option: index + 1, label: question.options[index].slice(0, PREVIEW_CHARS) };
    } else {
      // A menu the transcript does not show as one pending question (or any other menu): never free text into it.
      if (screen.kind === "menu") return { ok: false, reason: "menu_open" };
      if (turn.lastType !== "assistant") return { ok: false, reason: "not_waiting" };
      if (!screen.inputEmpty) return { ok: false, reason: "input_not_empty" };
      const clean = quoteOriginLines(sanitiseAnswer(req.answer));
      if (clean === "") return { ok: false, reason: "empty_answer" };
      if (clean.length > MAX_ANSWER_CHARS) return { ok: false, reason: "too_long" };
      bytes = textAnswerBytes(name, clean);
      record = { ...base, kind: "text", preview: clean.slice(0, PREVIEW_CHARS) };
    }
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
    return { ok: true, bytes, record: full, menuToolUseId: record.kind === "menu" ? turn.pending!.toolUseId : null, written, abort };
  }

  async function waitLanded(transcript: string, toolUseId: string): Promise<boolean> {
    const deadline = now() + landTimeoutMs;
    for (;;) {
      if (questionAnswered(transcript, toolUseId, deps.transcriptFs)) return true;
      if (now() >= deadline) return false;
      await sleep(LAND_POLL_MS);
    }
  }

  app.post(ANSWER_ROUTE, async (c) => {
    const taskId = c.req.param("id");
    const refuse = (reason: AnswerRefusal, assistant = "?") => {
      console.warn(`[assistant-answer] task ${taskId}: refused ${reason} (assistant ${assistant})`);
      return c.json({ error: "answer_refused", reason, message: MESSAGES[reason] }, 409);
    };
    const presented = c.req.header(DAEMON_TOKEN_HEADER);
    if (presented === undefined) return c.json({ error: "daemon_token_required" }, 403);
    const check = deps.verifyToken(presented);
    if (!check.ok) {
      console.warn(`[assistant-answer] daemon token refused (${check.reason}): ${check.message}`);
      return c.json({ error: "daemon_token_refused", reason: check.reason }, 403);
    }
    if (Number(c.req.header("content-length") ?? 0) > MAX_BODY_CHARS * 4) return c.json({ error: "invalid_request", field: "body too large" }, 400);
    const req = parseRequest(await c.req.text());
    if (typeof req === "string") return c.json({ error: "invalid_request", field: req }, 400);

    const task = deps.store.get(taskId);
    if (task === undefined) return c.json({ error: "task_not_found" }, 404);
    // An item id that was used before is answered from the store, before any other check: a replay is not a new send (WU 5).
    if (req.itemId !== undefined) {
      let used: ReturnType<AnswerItemStore["get"]>;
      try {
        used = deps.items.get(req.itemId);
      } catch (err) {
        console.warn(`[assistant-answer] item store unreadable: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
        return c.json({ error: "answer_audit_unavailable" }, 503);
      }
      if (used !== null) {
        if (used.taskId !== taskId || used.assistant !== req.assistant || used.turnRef !== req.turnRef) return refuse("item_mismatch", req.assistant);
        // A replay must be the same send: another text under a used id is refused, not answered with the first result.
        if (used.answerSha256 !== undefined && used.answerSha256 !== sha256Hex(req.answer)) return refuse("item_text_mismatch", req.assistant);
        if (activeItems.has(req.itemId)) return refuse("answer_in_progress", req.assistant); // being written right now by this server (also while a menu answer is still landing)
        if (used.state === "written") return c.json({ sent: true, result: "already_sent", ...used.result });
        console.warn(`[assistant-answer] task ${taskId}: item ${req.itemId} was marked writing and never finished: send_indeterminate`);
        return c.json({ error: "send_indeterminate", itemId: req.itemId, message: INDETERMINATE_MESSAGE }, 409);
      }
    }
    const who = gate(task, req);
    if (!who.ok) return "reason" in who ? refuse(who.reason, req.assistant) : c.json(who.body, who.status);

    if (inFlight.has(taskId)) return refuse("answer_in_progress", req.assistant);
    inFlight.add(taskId);
    if (req.itemId !== undefined) activeItems.add(req.itemId);
    try {
      const pty = deps.ptyManager.get(taskId);
      if (pty === undefined || !isClaudeProgram(pty.shell)) return refuse("no_session", req.assistant);
      if (typing(taskId)) return refuse("typing", req.assistant);
      const transcript = await deps.transcriptPath(task.sessionUuid);
      if (transcript === null) return refuse("no_transcript", req.assistant);

      const decision = decideAndWrite(task, req, pty, transcript);
      if (!decision.ok) {
        if ("audit" in decision) return c.json({ error: "answer_audit_unavailable" }, 503);
        if ("writeFailed" in decision) return c.json({ error: "answer_write_failed" }, 503);
        if ("gateFail" in decision) return c.json(decision.gateFail.body, decision.gateFail.status);
        return refuse(decision.reason, req.assistant);
      }
      const writeError = await Promise.race([decision.written, sleep(WRITE_DONE_MAX_MS).then(() => new Error("the terminal write did not finish"))]);
      if (writeError !== undefined) {
        // The turn stays spent. Stop the burst, then close the paste it may have left open (queued behind it); not for a write that never started (WU 12).
        console.warn(`[assistant-answer] task ${taskId}: pty write abandoned: ${writeError.message}`);
        decision.abort.on = true;
        if (decision.record.kind === "text" && writeError.message !== "a write is already draining") deps.ptyManager.write(taskId, PASTE_END, "server");
        try {
          deps.audit.append({ v: 1, event: "landed", at: new Date(now()).toISOString(), taskId, turnRef: req.turnRef, landed: false });
        } catch {} // the sent line alone still spends the slot
        return c.json({ error: "answer_write_failed" }, 503);
      }
      const { record: sent } = decision;
      const stored: StoredResult = { taskId, assistant: req.assistant, turnRef: req.turnRef, kind: sent.kind, option: sent.option ?? null, writtenHash: sent.writtenHash, landed: null, at: sent.at };
      // The write is done: `written`. When this line cannot be stored the item stays `writing`, and a replay says send_indeterminate (safe).
      const markWritten = (result: StoredResult): void => {
        if (req.itemId === undefined) return;
        try {
          deps.items.markWritten(req.itemId, result);
        } catch (err) {
          console.warn(`[assistant-answer] task ${taskId}: item not marked written: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
        }
      };
      markWritten(stored);
      let landed: boolean | null = null;
      if (decision.menuToolUseId !== null) {
        landed = await waitLanded(transcript, decision.menuToolUseId);
        markWritten({ ...stored, landed });
        try {
          deps.audit.append({ v: 1, event: "landed", at: new Date(now()).toISOString(), taskId, turnRef: req.turnRef, landed });
        } catch (err) {
          console.warn(`[assistant-answer] task ${taskId}: landed record not written: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
        }
        if (!landed) console.warn(`[assistant-answer] task ${taskId}: menu answer not seen in the transcript within ${landTimeoutMs} ms; not retried`);
      }
      console.info(`[assistant-answer] task ${taskId}: ${sent.kind} answer sent by ${req.assistant}`);
      return c.json({ sent: true, result: "sent", taskId, assistant: req.assistant, turnRef: req.turnRef, kind: sent.kind, option: sent.option ?? null, writtenHash: sent.writtenHash, landed, at: sent.at });
    } finally {
      inFlight.delete(taskId);
      if (req.itemId !== undefined) activeItems.delete(req.itemId);
    }
  });

  app.get(ANSWER_LINES_ROUTE, (c) => {
    const taskId = c.req.param("id");
    if (deps.store.get(taskId) === undefined) return c.json({ error: "task_not_found" }, 404);
    const state = deps.readState(deps.leadsRoot);
    if (!state.ok && state.reason === "absent") return c.json({ answers: [] });
    try {
      return c.json({ answers: answerLinesFor(deps.audit.read(), taskId) });
    } catch {
      return c.json({ error: "answer_audit_unavailable" }, 503);
    }
  });
}
