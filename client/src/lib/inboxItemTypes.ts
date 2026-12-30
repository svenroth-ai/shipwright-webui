/*
 * inboxItemTypes.ts — the InboxItem discriminated union, split out of
 * externalApi.ts (grandfathered at the bloat ceiling,
 * shipwright_bloat_baseline.json) rather than growing that file further.
 * Re-exported from externalApi.ts so existing import sites are unaffected.
 */
import type { LeadQuestionInboxItem } from "./leadQuestionApi";
import type { SwInboxAction } from "./swInboxApi";

/**
 * A pending Inbox interaction. Discriminated union on `kind` (iterate
 * 2026-05-15 inbox-awaiting-user):
 *  - `ask_tool` — an unanswered `AskUserQuestion` (or other allowlisted)
 *    tool_use, dismissable.
 *  - `text_question` — a plain-text end-of-turn question Claude printed in
 *    the terminal with no tool_use block. Carries only the detected text;
 *    auto-clears on the next user reply (no dismiss action).
 *  - `terminal_prompt` — a waiting picker detected in the live terminal
 *    mirror; read-only, auto-clears once answered.
 *  - `lead_question` (`./leadQuestionApi.ts`) — WRITTEN, not derived; no
 *    `bestEffort` (hence the base/common split below).
 *  - `codex_watcher` (Codex Light AC6) — an ephemeral notice from
 *    observer (failed launch confirmation or failed delivery).
 *    no reply is required.
 *  - `codex_approval` (Codex Light §5.3) — a pending Codex approval dialog
 *    detected in the live terminal; read-only, auto-clears once answered
 *    — same shape/semantics as `terminal_prompt`, just Codex's own prompt
 *    text instead of a Claude `AskUserQuestion` picker.
 *  - `codex_error` (Codex Light §5.3) — a Codex-reported structured error
 *    (turn abort, rate limit, etc.) detected in the live terminal.
 *    Informational — no reply is required.
 */
export interface InboxItemBase {
  taskId: string;
  sessionUuid: string;
  taskTitle: string;
}
interface InboxItemCommon extends InboxItemBase {
  bestEffort: true;
}

export interface AskToolInboxItem extends InboxItemCommon {
  kind: "ask_tool";
  toolUseId: string;
  toolName: string;
  input: unknown;
}

export interface TextQuestionInboxItem extends InboxItemCommon {
  kind: "text_question";
  /** uuid of the trailing turn's last assistant event — stable id. */
  questionId: string;
  /** Detected question text, server-capped at 2000 chars. */
  questionText: string;
}

/**
 * iterate-2026-05-18-inbox-terminal-prompts — a waiting AskUserQuestion
 * picker detected in the LIVE embedded-terminal mirror. A waiting picker
 * never appears in the JSONL (Claude Code journals a tool turn only after
 * it returns), so this is derived from the terminal viewport, not the
 * transcript. Read-only; auto-clears once the picker is answered.
 */
export interface TerminalPromptInboxItem extends InboxItemCommon {
  kind: "terminal_prompt";
  /** Visible picker block (question + options + footer), capped at 2000. */
  promptText: string;
}

/**
 * iterate-2026-10-29-inbox-guided-phase-questions — a guided-mode phase is
 * paused at a human gate (`run_loop_state.json` → `paused_human_gate`) and
 * waits for an answer in the task's terminal. Durable fallback for when the
 * live picker text is not detectable; read-only, auto-clears on resume.
 */
export interface PhaseGateInboxItem extends InboxItemCommon {
  kind: "phase_gate";
  promptText: string;
}

/** Codex Light AC6 — mirrors the server's `codex_watcher` AggregatedEntry
 *  kind (`server/src/external/inbox/_codex.ts`). */
export interface CodexWatcherInboxItem extends InboxItemCommon {
  kind: "codex_watcher";
  noticeKind:
    | "delivery_error"
    | "launch_confirmation_failed";
  detail: string;
}

/** Codex Light §5.3 — mirrors the server's `codex_approval` AggregatedEntry
 *  kind. Same read-only, terminal-answered semantics as `terminal_prompt`. */
export interface CodexApprovalInboxItem extends InboxItemCommon {
  kind: "codex_approval";
  promptText: string;
}

/** Codex Light §5.3 — mirrors the server's `codex_error` AggregatedEntry
 *  kind. Informational — no reply is required. */
export interface CodexErrorInboxItem extends InboxItemCommon {
  kind: "codex_error";
  errorText: string;
}

/** WU 4A2 — mirrors the server's `assistant_session` AggregatedEntry kind
 *  (`server/src/external/assistant-start/liveness-route.ts`): an assistant's
 *  session was interrupted (`at` = when), or is idle and will be closed at
 *  `at`. Informational; the WebUI never starts it again by itself. */
export interface AssistantSessionInboxItem extends InboxItemBase {
  kind: "assistant_session";
  assistant: string | null;
  /** "waiting" (FR-01.82): a work session sits on a permission or trust prompt. */
  noticeKind: "interrupted" | "idle" | "waiting";
  /** An interrupted session a new start can resume (false: who started it is unknown, or another assistant holds the task). */
  resumable: boolean;
  at: string;
}

/** A stopped change or open product decision of a Shipwright 2.0 project (server `core/sw-inbox.ts`).
 *  No task or session stands behind it. */
export interface SwQuestionInboxItem extends InboxItemBase {
  kind: "sw_question";
  projectId: string;
  /** The change or finding id. */
  refId: string;
  title: string;
  text: string;
  /** A notice about the status read, not a question: it failed, or has not finished. */
  notice?: "error" | "loading";
  /** A stopped change: whether a decision answers it, and of which type. */
  stop?: "product" | "decision" | "other";
  /** What the operator may answer; absent: read only. */
  action?: SwInboxAction;
}

export type InboxItem =
  | SwQuestionInboxItem
  | AssistantSessionInboxItem
  | AskToolInboxItem
  | TextQuestionInboxItem
  | TerminalPromptInboxItem
  | PhaseGateInboxItem
  | LeadQuestionInboxItem
  | CodexWatcherInboxItem
  | CodexApprovalInboxItem
  | CodexErrorInboxItem;
