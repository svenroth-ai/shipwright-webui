/*
 * chat-record-reasons.ts — the closed list of words a log line may give for a chat that is not connected again or leaves the
 * reconnect record (FR-01.86). Anything else is "error": a message can hold a path or an address.
 */
import type { ChatEndReason } from "./chat-types.js";

/** A `Record` so that a new end reason cannot be forgotten here. */
const ENDS: Record<ChatEndReason, true> = { process_ended: true, closed: true, idle_timeout: true, server_shutdown: true, bypass_detected: true, chat_cli_incompatible: true, task_closed: true, stopped: true, spawn_failed: true, session_switched: true, view_switched: true, made_room: true, task_taken: true };

/** Why the reconnect at start did not start a chat (the gates of `startForRemote` and its own bounds). */
const REFUSALS = ["no_conversation", "remote_off", "session_held_by_process", "orphan_process_alive", "task_not_found", "task_done", "task_view_terminal", "chat_disabled", "sw_draft", "codex_task", "assistant_task", "terminal_session_running", "session_maybe_live_elsewhere", "too_many_chats", "view_switching", "cli_not_found", "chat_cli_unsupported", "spawn_failed", "handshake_failed", "thread_mismatch", "start_cancelled", "folder_not_trusted", "task_cwd_unresolvable"];

const KNOWN = new Set([...Object.keys(ENDS), ...REFUSALS, "record_too_old", "record_unreadable", "ended_repeatedly", "continue_limit"]);

export const recordReason = (code: string): string => (KNOWN.has(code) ? code : "error");
