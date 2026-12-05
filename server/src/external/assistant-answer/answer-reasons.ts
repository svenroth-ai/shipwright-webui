/*
 * answer-reasons.ts — the closed list of reasons a watcher answer is refused
 * (409 answer_refused), with the log sentence for each (assistant-sessions
 * WU 11). contracts/answer.contract.json lists the same set; its test fails
 * on drift.
 */
import { MAX_ANSWER_CHARS } from "./answer-text.js";

export const ANSWER_REFUSAL_REASONS = [
  "not_watched", "assistant_not_active", "assistant_not_acting", "task_done", "answer_in_progress", "no_session",
  "no_transcript", "transcript_unreadable", "turn_moved", "tool_pending", "typing", "pty_busy", "session_busy", "screen_unavailable", "trust_dialog",
  "permission_prompt", "multi_question", "multi_select", "not_an_option", "menu_not_on_screen", "menu_input_active", "menu_open",
  "not_waiting", "input_not_empty", "empty_answer", "too_long", "already_answered", "session_hourly_limit",
  "item_required", "item_not_approved", "item_mismatch", "item_text_mismatch",
] as const;
export type AnswerRefusal = (typeof ANSWER_REFUSAL_REASONS)[number];

export const REFUSAL_MESSAGES: Record<AnswerRefusal, string> = {
  not_watched: "the task is not watched by this assistant",
  assistant_not_active: "the assistant does not exist or is not active",
  assistant_not_acting: "only an assistant in stage acts answers a watched session",
  task_done: "the task is done",
  answer_in_progress: "another answer to this session is being written",
  no_session: "no Claude Code session of this task runs in this WebUI server",
  no_transcript: "the session has no transcript yet",
  transcript_unreadable: "the session's transcript cannot be read",
  turn_moved: "the conversation moved on since turnRef",
  tool_pending: "the session is running a tool or waiting for a permission; it is not waiting for an answer",
  typing: "the operator is typing in this session",
  pty_busy: "an earlier write to this terminal is still draining; nothing is queued behind it",
  session_busy: "the session is working on a turn",
  screen_unavailable: "the session's screen cannot be read; nothing is written blind",
  trust_dialog: "the session shows the folder trust dialog",
  permission_prompt: "the session shows a permission prompt; those stay with the operator",
  multi_question: "the open question has more than one part",
  multi_select: "the open question allows more than one choice",
  not_an_option: "the answer is not one of the question's options",
  menu_not_on_screen: "the question is not shown on screen with that option",
  menu_input_active: "the picker's highlight is not on one of the question's options (the operator may be typing a custom answer)",
  menu_open: "a menu is open; free text is never typed into it",
  not_waiting: "the model is still working on its turn; free text waits for its reply",
  input_not_empty: "the session's input box is not visibly empty; an unsent draft is never sent with an answer",
  empty_answer: "the answer is empty after cleaning",
  too_long: `the answer is longer than ${MAX_ANSWER_CHARS} characters`,
  already_answered: "this turn was already answered",
  session_hourly_limit: "three answers were sent to this session within the last hour",
  item_required: "an assistant in stage proposes sends only an answer the operator approved: the request carries no itemId",
  item_not_approved: "the item is not an answer of this assistant that the operator approved (unknown, another kind, a notice, not yet decided, declined, or decided by an assistant)",
  item_mismatch: "the approved item is for another task or another turn than this request, or its id was used for another one",
  item_text_mismatch: "the answer text is not the text the operator approved (its sha256 differs from the item's)",
};
