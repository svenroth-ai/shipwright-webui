/*
 * routes/org-watcher-items.ts — what the Inbox needs beyond the common fields of a `watcher_answer` item
 * (assistant-sessions WU 12, AS-6, AS-19).
 *
 * Contract consumed: Leadwright origin/main d97a9577 (unit 12 #176).
 *   - item `{ kind: "watcher_answer", assistant, ref: <turnRef>, sessionTaskId: <watched task>, state, reason }`
 *     (`lib/watcher-answer.ts` `openWatcherItem`); the answer text itself is kept beside it in a Leadwright file the
 *     WebUI never reads: only the preview in the reason is shown.
 *   - a proposal: reason `<why it is not sent>; proposed answer: <preview>` (`daemon/watcher-send.ts` `itemFor`: a
 *     `proposes` watcher, or a send that failed and may clear). Approve = the watcher's next tick sends it through the
 *     WU 11 route, which answers only for a watcher in stage `acts`.
 *   - a notice: reason `not sent, <why>; answer it in the terminal (approving this entry only closes it)[; the answer
 *     was: <preview>]` (`noticeInDraft`), or `the watched session waits on <tool> (a permission prompt ...); a watcher
 *     never answers that: answer it in the terminal` (`daemon/watcher-wakes.ts`). Since Leadwright 3B (e5ea56f) a notice
 *     item carries the structured flag `notice: true`, which decides; only an item WITHOUT the field (an older
 *     Leadwright) is still recognised by the two fixed wordings, and anything else reads as a proposal and its reason is
 *     shown verbatim (wake-session WU 5, FR-01.79).
 *   - whether the question is still open is not in Leadwright's state: a `watcher_answer` item is never closed when
 *     the operator answers in the terminal. The WebUI reads it from the watched session's transcript, by the rule of
 *     the answer route (`turnRef` = the last turn entry's uuid, or a pending question's tool_use id).
 */

import { readTurn, turnMatches } from "../external/assistant-answer/transcript-turn.js";
import type { WatcherAnswerView } from "../types/org-items.js";

/** The task and transcript lookups the question check needs; absent in a test or a server without a session store. */
export interface WatchedSessions {
  task(taskId: string): { state: string; sessionUuid: string; title: string } | undefined;
  transcriptPath(sessionUuid: string): Promise<string | null>;
}

/** At most this many sessions' transcripts are read per list request; the rest read as `unknown` (their buttons stay). */
export const WATCHED_SESSIONS_MAX = 8;
const QUESTION_TEXT_MAX = 400;
const PROPOSED_MARK = "; proposed answer: ";
const NOTICE_MARK = "(approving this entry only closes it)";
const NOTICE_START = "not sent, "; // a proposal's failed send reads "not sent: ", with a colon
const ANSWER_WAS = "; the answer was: ";
const PROMPT_NOTICE_START = "the watched session waits on ";
const ANSWER_MAX = 700;

/**
 * A notice item names itself in its reason (Leadwright has no flag for it): approving it only closes it. Only the part
 * Leadwright writes itself counts: a proposal's preview is a model's text and may contain any phrase, so the marker must
 * come before `; the answer was: ` and the reason must open with the notice's own start.
 */
export function isWatcherNotice(reason: string | null): boolean {
  if (reason === null) return false;
  if (reason.startsWith(PROMPT_NOTICE_START)) return true;
  if (!reason.startsWith(NOTICE_START)) return false;
  const was = reason.indexOf(ANSWER_WAS);
  const own = was < 0 ? reason : reason.slice(0, was);
  return own.includes(NOTICE_MARK);
}

/** Whether an item is a notice: Leadwright's structured flag when the item carries one (3B), else the old wording match (an older Leadwright). */
export function itemIsNotice(item: { reason?: string; notice?: boolean }): boolean {
  return item.notice !== undefined ? item.notice : isWatcherNotice(item.reason ?? null);
}

/** The proposed answer's preview, the part of the reason after the FIRST `; proposed answer: ` (Leadwright's own words before it never contain the mark; the answer after it may); null when it has none. */
export function proposedAnswerOf(reason: string | null): string | null {
  const at = reason === null ? -1 : reason.indexOf(PROPOSED_MARK);
  if (reason === null || at < 0) return null;
  const text = reason.slice(at + PROPOSED_MARK.length).trim();
  return text === "" ? null : text.slice(0, ANSWER_MAX);
}

/** Leadwright's own words without the proposed answer: the reason up to the first `; proposed answer: ` (a notice: all of it). */
export function whyOf(reason: string | null, notice: boolean): string | null {
  if (reason === null) return null;
  const at = reason.indexOf(PROPOSED_MARK);
  const text = (notice || at < 0 ? reason : reason.slice(0, at)).trim();
  return text === "" ? null : text.slice(0, ANSWER_MAX);
}

export type QuestionCheck = Pick<WatcherAnswerView, "question" | "questionText" | "sessionTitle">;

/** Whether the question the item answers is still the session's last turn. Never throws; a failed read is `unknown`. */
export async function checkQuestion(sessions: WatchedSessions | undefined, taskId: string | null, turnRef: string | null): Promise<QuestionCheck> {
  const unknown: QuestionCheck = { question: "unknown", questionText: null, sessionTitle: null };
  if (sessions === undefined || taskId === null || turnRef === null) return unknown;
  try {
    const task = sessions.task(taskId);
    if (task === undefined) return unknown; // the store may not know it (yet): the buttons stay, the answer route checks again
    const base = { sessionTitle: task.title };
    if (task.state === "done") return { ...base, question: "gone", questionText: null };
    const file = await sessions.transcriptPath(task.sessionUuid);
    if (file === null) return { ...unknown, ...base };
    const turn = readTurn(file);
    if (!turn.ok) return { ...unknown, ...base };
    if (!turnMatches(turn, turnRef)) return { ...base, question: "gone", questionText: null };
    const asked = turn.pending?.questions[0]?.question;
    return { ...base, question: "open", questionText: typeof asked === "string" && asked.trim() !== "" ? asked.trim().slice(0, QUESTION_TEXT_MAX) : null };
  } catch {
    return unknown;
  }
}

/** The extra view of one open `watcher_answer` item; `check` is `unknown` when the session could not be read. */
export function watcherAnswerView(
  item: { reason?: string; notice?: boolean; answerLength?: number; answerSha256?: string },
  stage: WatcherAnswerView["stage"],
  check: QuestionCheck,
  fullAnswer: string | null = null,
): WatcherAnswerView {
  const reason = item.reason ?? null;
  // Fail closed: only a positively recognised proposal reads as an answer Approve may send; unknown or truncated wording is a notice.
  const answer = itemIsNotice(item) ? null : proposedAnswerOf(reason);
  const notice = answer === null;
  return {
    stage,
    form: notice ? "notice" : "answer",
    proposedAnswer: answer,
    why: whyOf(reason, notice),
    ...check,
    answerLength: notice ? null : (item.answerLength ?? null),
    answerSha256: notice ? null : (item.answerSha256 ?? null),
    fullAnswer: notice ? null : fullAnswer,
  };
}
