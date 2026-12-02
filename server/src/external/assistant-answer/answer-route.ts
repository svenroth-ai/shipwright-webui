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
 *   - `turnRef` still names where the transcript stands (transcript-turn.ts);
 *   - the screen shows no trust dialog and no permission prompt, and its
 *     mirror is readable;
 *   - a pending AskUserQuestion is answered only as one raw digit, only for a
 *     single-question single-select menu that is on screen with that option,
 *     and only when the answer equals an option label; free text only when
 *     no menu is open;
 *   - the brakes of answer-audit.ts (one per turnRef, three per session per
 *     hour) from the route's OWN audit.
 * The turn, typing, screen and brake checks are repeated in ONE synchronous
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
import { PREVIEW_CHARS, answerLinesFor, brakeHit, type AnswerAudit, type SentRecord } from "./answer-audit.js";
import { optionOnScreen, readScreen } from "./answer-screen.js";
import { MAX_ANSWER_CHARS, menuAnswerBytes, sanitiseAnswer, textAnswerBytes, type AnswerBytes } from "./answer-text.js";
import { questionAnswered, readTurn, turnMatches, type TranscriptFs } from "./transcript-turn.js";

export const ANSWER_ROUTE = "/api/external/tasks/:id/answer";
export const ANSWER_LINES_ROUTE = "/api/external/tasks/:id/answers";
/** "The operator is typing": input into the terminal within this window. */
export const TYPING_WINDOW_MS = 30_000;
export const LAND_TIMEOUT_MS = 15_000;
const LAND_POLL_MS = 500;
const MAX_BODY_CHARS = 64 * 1024;
const TURN_REF_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** Every `reason` of a 409 answer_refused; the contract lists the same set. */
export const ANSWER_REFUSAL_REASONS = [
  "not_watched", "assistant_not_active", "assistant_not_acting", "task_done", "answer_in_progress", "no_session",
  "no_transcript", "transcript_unreadable", "turn_moved", "typing", "screen_unavailable", "trust_dialog",
  "permission_prompt", "multi_question", "multi_select", "not_an_option", "menu_not_on_screen", "menu_open",
  "empty_answer", "too_long", "already_answered", "session_hourly_limit",
] as const;
export type AnswerRefusal = (typeof ANSWER_REFUSAL_REASONS)[number];

export interface AnswerRouteDeps {
  store: { get(taskId: string): ExternalTask | undefined };
  ptyManager: Pick<PtyManager, "get" | "write" | "lastInputAt" | "peekTerminalText">;
  leadsRoot: string;
  readState: ReadStateFn;
  verifyToken: (presented: string) => DaemonTokenCheck;
  /** The transcript file of a session, or null when there is none. */
  transcriptPath: (sessionUuid: string) => Promise<string | null>;
  audit: AnswerAudit;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  landTimeoutMs?: number;
  transcriptFs?: TranscriptFs;
}

interface AnswerRequest {
  assistant: string;
  turnRef: string;
  answer: string;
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
  return { assistant: b.assistant, turnRef: b.turnRef, answer: b.answer };
}

type Decision = { ok: true; bytes: AnswerBytes; record: SentRecord; menuToolUseId: string | null } | { ok: false; reason: AnswerRefusal } | { ok: false; audit: true };

const MESSAGES: Record<AnswerRefusal, string> = {
  not_watched: "the task is not watched by this assistant",
  assistant_not_active: "the assistant does not exist or is not active",
  assistant_not_acting: "only an assistant in stage acts answers a watched session",
  task_done: "the task is done",
  answer_in_progress: "another answer to this session is being written",
  no_session: "no Claude Code session of this task runs in this WebUI server",
  no_transcript: "the session has no transcript yet",
  transcript_unreadable: "the session's transcript cannot be read",
  turn_moved: "the conversation moved on since turnRef",
  typing: "the operator is typing in this session",
  screen_unavailable: "the session's screen cannot be read; nothing is written blind",
  trust_dialog: "the session shows the folder trust dialog",
  permission_prompt: "the session shows a permission prompt; those stay with the operator",
  multi_question: "the open question has more than one part",
  multi_select: "the open question allows more than one choice",
  not_an_option: "the answer is not one of the question's options",
  menu_not_on_screen: "the question is not shown on screen with that option",
  menu_open: "a menu is open; free text is never typed into it",
  empty_answer: "the answer is empty after cleaning",
  too_long: `the answer is longer than ${MAX_ANSWER_CHARS} characters`,
  already_answered: "this turn was already answered",
  session_hourly_limit: "three answers were sent to this session within the last hour",
};

export function registerAnswerRoutes(app: Hono, deps: AnswerRouteDeps): void {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const landTimeoutMs = deps.landTimeoutMs ?? LAND_TIMEOUT_MS;
  const inFlight = new Set<string>();
  const typing = (taskId: string): boolean => {
    const at = deps.ptyManager.lastInputAt(taskId);
    return at !== null && now() - at < TYPING_WINDOW_MS;
  };

  /** The last checks, the audit line and the write: synchronous, so nothing lands in between. */
  function decideAndWrite(task: ExternalTask, req: AnswerRequest, name: string, ptyMeta: object, transcript: string): Decision {
    const taskId = task.taskId;
    if (deps.ptyManager.get(taskId) !== ptyMeta) return { ok: false, reason: "no_session" };
    const turn = readTurn(transcript, deps.transcriptFs);
    if (!turn.ok) return { ok: false, reason: turn.reason === "partial_line" ? "turn_moved" : "transcript_unreadable" };
    if (!turnMatches(turn, req.turnRef)) return { ok: false, reason: "turn_moved" };
    if (typing(taskId)) return { ok: false, reason: "typing" };
    const screen = readScreen(deps.ptyManager.peekTerminalText(taskId));
    if (screen.kind === "unavailable") return { ok: false, reason: "screen_unavailable" };
    if (screen.kind === "trust_dialog" || screen.kind === "permission_prompt") return { ok: false, reason: screen.kind };

    let bytes: AnswerBytes;
    let record: Omit<SentRecord, "writtenHash">;
    const at = new Date(now()).toISOString();
    const base = { v: 1 as const, event: "sent" as const, at, taskId, sessionUuid: task.sessionUuid, assistant: req.assistant, turnRef: req.turnRef };
    if (turn.pending !== null) {
      const [question, ...more] = turn.pending.questions;
      if (question === undefined || more.length > 0) return { ok: false, reason: "multi_question" };
      if (question.multiSelect) return { ok: false, reason: "multi_select" };
      const index = question.options.indexOf(req.answer.trim());
      if (index < 0 || index > 8) return { ok: false, reason: "not_an_option" };
      if (screen.kind !== "menu" || screen.block === null || !optionOnScreen(screen.block, index + 1, question.options[index])) return { ok: false, reason: "menu_not_on_screen" };
      bytes = menuAnswerBytes(index + 1);
      record = { ...base, kind: "menu", option: index + 1, label: question.options[index].slice(0, PREVIEW_CHARS) };
    } else {
      // A menu the transcript does not show as one pending question (or any other menu): never free text into it.
      if (screen.kind === "menu") return { ok: false, reason: "menu_open" };
      const clean = sanitiseAnswer(req.answer);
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
    const brake = brakeHit(records, taskId, req.turnRef, now());
    if (brake !== null) return { ok: false, reason: brake };
    const full: SentRecord = { ...record, writtenHash: bytes.writtenHash };
    try {
      deps.audit.append(full);
    } catch (err) {
      console.warn(`[assistant-answer] audit not written, nothing sent: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
      return { ok: false, audit: true };
    }
    deps.ptyManager.write(taskId, bytes.bytes, "server");
    return { ok: true, bytes, record: full, menuToolUseId: record.kind === "menu" ? turn.pending!.toolUseId : null };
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
    const req = parseRequest(await c.req.text());
    if (typeof req === "string") return c.json({ error: "invalid_request", field: req }, 400);

    const task = deps.store.get(taskId);
    if (task === undefined) return c.json({ error: "task_not_found" }, 404);
    const state = deps.readState(deps.leadsRoot);
    if (!state.ok) {
      if (state.reason === "absent") return c.json({ error: "leadwright_not_set_up" }, 404);
      return c.json({ error: "leadwright_state_unusable", reason: state.reason }, 503);
    }
    if (state.state.watchedByInvalid !== undefined) return c.json({ error: "leadwright_state_unusable", reason: "watched_by_invalid" }, 503);
    const watch = state.state.watchedBy && Object.hasOwn(state.state.watchedBy, taskId) ? state.state.watchedBy[taskId] : undefined;
    if (watch === undefined || watch.assistant !== req.assistant) return refuse("not_watched", req.assistant);
    const record = state.state.assistants && Object.hasOwn(state.state.assistants, req.assistant) ? state.state.assistants[req.assistant] : undefined;
    if (record === undefined || record.status !== "active") return refuse("assistant_not_active", req.assistant);
    if (record.stage !== "acts") return refuse("assistant_not_acting", req.assistant);
    if (task.state === "done") return refuse("task_done", req.assistant);

    if (inFlight.has(taskId)) return refuse("answer_in_progress", req.assistant);
    inFlight.add(taskId);
    try {
      const pty = deps.ptyManager.get(taskId);
      if (pty === undefined || !isClaudeProgram(pty.shell)) return refuse("no_session", req.assistant);
      if (typing(taskId)) return refuse("typing", req.assistant);
      const transcript = await deps.transcriptPath(task.sessionUuid);
      if (transcript === null) return refuse("no_transcript", req.assistant);

      const decision = decideAndWrite(task, req, typeof record.name === "string" && record.name.trim() !== "" ? record.name : req.assistant, pty, transcript);
      if (!decision.ok) return "audit" in decision ? c.json({ error: "answer_audit_unavailable" }, 503) : refuse(decision.reason, req.assistant);
      let landed: boolean | null = null;
      if (decision.menuToolUseId !== null) {
        landed = await waitLanded(transcript, decision.menuToolUseId);
        try {
          deps.audit.append({ v: 1, event: "landed", at: new Date(now()).toISOString(), taskId, turnRef: req.turnRef, landed });
        } catch (err) {
          console.warn(`[assistant-answer] task ${taskId}: landed record not written: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
        }
        if (!landed) console.warn(`[assistant-answer] task ${taskId}: menu answer not seen in the transcript within ${landTimeoutMs} ms; not retried`);
      }
      const { record: sent } = decision;
      console.info(`[assistant-answer] task ${taskId}: ${sent.kind} answer sent by ${req.assistant}`);
      return c.json({ sent: true, taskId, assistant: req.assistant, turnRef: req.turnRef, kind: sent.kind, option: sent.option ?? null, writtenHash: sent.writtenHash, landed, at: sent.at });
    } finally {
      inFlight.delete(taskId);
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
