/*
 * chatRefusalText — plain-language text for everything the chat can refuse or end on (FR-01.86,
 * AC-10, E-3). One table per code family; each is a total Record over the mirrored union, so a new
 * server code fails the type check here, and a test pins that every entry is non-empty. An unknown
 * code (a newer server) gets the fallback, never a blank pane.
 */
import type { ChatEndReason, ChatErrorCode } from "../types/chatWire";

export const ERROR_TEXT: Record<ChatErrorCode, string> = {
  chat_disabled: "Chat is switched off in the settings. Reload the page to see the task as a terminal.",
  task_not_found: "This task no longer exists.",
  task_cwd_unresolvable: "The task's folder cannot be found on this computer.",
  origin_refused: "This page is not allowed to open a chat from where it is served.",
  folder_not_trusted: "Claude does not trust this folder yet. Open it once in a terminal with Claude and accept the trust question, then try again.",
  assistant_options_refused: "This model is no longer allowed. Review the available choices before sending.",
  assistant_task: "This task belongs to an assistant and cannot be shown as a chat.",
  codex_task: "Chat does not run Codex tasks yet.",
  task_done: "This task is closed. Re-open it to chat again.",
  terminal_session_running: "A terminal is running for this task. Stop that terminal session first, then try again.",
  session_maybe_live_elsewhere: "This conversation was used a moment ago and may still be open in another terminal. Close it there, wait a few seconds and try again.",
  chat_cli_unsupported: "The installed Claude Code is too old for chat. Update it and try again.",
  cli_not_found: "Claude Code is not installed on this computer, or it cannot be found.",
  spawn_failed: "Claude could not be started. Try again in a moment.",
  handshake_failed: "The chat could not be started. Try again in a moment.",
  thread_mismatch: "This task already belongs to another conversation, so the chat was not started.",
  chat_session_running: "A chat is already running for this task.",
  invalid_frame: "The message could not be understood by the server.",
  frame_too_large: "That message is too large to send.",
  invalid_mode: "That permission mode is not available.",
  invalid_model: "That model name is not valid.",
  unknown_item: "That request is no longer there.",
  already_decided: "That request was already answered.",
  not_running: "Claude is not running yet.",
  turn_running: "Claude is working. Change this between turns.",
  image_not_allowed: "One of the images cannot be sent. Add it again.",
  process_ended: "The Claude process has ended.",
  session_ended: "This chat has ended.",
  sw_refused: "The message was not taken.",
  start_cancelled: "The start was cancelled.",
  too_many_frames: "Too many things were sent at once. Wait a moment and try again.",
  session_clear_refused: "That command would detach this task from its history, so it was not sent. To start over, start a new task.",
  usage_credits_refused: "That command opens a browser window on the computer that runs the Command Center, so the chat does not send it. Open the usage page yourself.",
  no_conversation: "There is no earlier conversation to continue yet.",
  task_view_terminal: "This task is shown as a terminal. Use View in the info panel to switch it back to the chat.",
  chat_view: "This task is shown as a chat, so no terminal is opened for it. Use Open in terminal to switch it.",
  sw_draft: "Launch this draft first.",
  view_switching: "This task is being switched between chat and terminal. Try again in a moment.",
  view_switch_needs_confirm: "Something is still running for this task (an answer or a terminal). Stop it or use the View row to switch, then try again.",
  chat_still_running: "The chat did not stop in time, so nothing was changed. Try again in a moment.",
  terminal_still_running: "The terminal session did not stop in time. Wait a moment and try again.",
  too_many_chats: "Too many chats are working at once. Wait for one to finish or stop one, then try again.",
  message_taken_back: "That message was taken back. Press Send to send it again.",
};

export const END_TEXT: Record<ChatEndReason, string> = {
  process_ended: "The Claude process ended. Send a message to continue the conversation.",
  closed: "The chat was closed. Send a message to continue.",
  idle_timeout: "The chat was idle for too long and was stopped. Send a message to continue.",
  server_shutdown: "The server was restarted. Send a message to continue the conversation.",
  bypass_detected: "The chat was stopped because Claude left the permission mode it was asked to keep.",
  chat_cli_incompatible: "The installed Claude Code does not match what chat expects. Update it and try again.",
  task_closed: "The task was closed, so the chat was stopped.",
  stopped: "The chat session was stopped. Send a message to start a new one.",
  spawn_failed: "Claude could not be started. Try again in a moment.",
  session_switched: "Claude switched to another session, so this chat was stopped. The task keeps its history.",
  view_switched: "This task was switched to the terminal, so the chat was stopped.",
  made_room: "This chat was stopped to make room for another one. Send a message to continue.",
  task_taken: "This task is no longer run as a chat (an assistant or another runtime took it over), so the chat was stopped.",
};

export const PASTE_TEXT: Record<string, string> = {
  image_too_large: "That image is too large (8 MB at most).",
  unsupported_image_type: "Only PNG, JPEG, WebP and GIF images can be added.",
  path_guard_traversal: "The image could not be stored safely.",
  path_guard_symlink_escape: "The image could not be stored safely.",
  content_length_required: "The image could not be sent. Try again.",
  invalid_multipart: "The image could not be sent. Try again.",
  missing_image_field: "The image could not be sent. Try again.",
  task_not_found: ERROR_TEXT.task_not_found,
  task_cwd_unresolvable: ERROR_TEXT.task_cwd_unresolvable,
  chat_disabled: ERROR_TEXT.chat_disabled,
  operator_route_refused: "This page is not allowed to upload images from where it is served.",
  internal_error: "The image could not be stored. Try again.",
};

export const ORIGIN_REASON_TEXT: Record<string, string> = {
  sec_fetch_site_not_same_origin: "Chat only opens from the page the Command Center itself serves.",
  sec_fetch_site_missing: "Chat only opens from the page the Command Center itself serves.",
  origin_missing: "Chat only opens from the page the Command Center itself serves.",
  origin_untrusted: "Chat is off while this Command Center trusts any address, or when this page is opened from an address it does not trust.",
};

const FALLBACK = "The chat cannot be opened right now.";

/** Codes only the view switch answers with (not part of the mirrored chat codes). */
const VIEW_SWITCH_TEXT: Record<string, string> = {
  view_not_saved: "The change could not be saved. Try again in a moment.",
  invalid_view: "That view is not available.",
  origin_refused: "This page is not allowed to switch the view from where it is served.",
  operator_route_refused: "This page is not allowed to switch the view from where it is served.",
  operator_route_unavailable: "The view cannot be switched right now. Try again in a moment.",
  unsupported_media_type: "The view could not be switched (the request was not understood).",
};

/** True for a code this module has a text for (the chat codes and the view-switch route codes). */
export function hasRefusalText(code: string): boolean {
  return Object.hasOwn(ERROR_TEXT, code) || Object.hasOwn(VIEW_SWITCH_TEXT, code);
}

type Client = "codex" | undefined;

/** A Codex chat reads the same sentences with its own name; the folder trust is Claude's own and keeps it. */
export const forClient = (text: string, client: Client, code?: string): string =>
  client === "codex" && code !== "folder_not_trusted" ? text.replace(/Claude Code|Claude/g, "Codex") : text;

export function errorText(code: string, client?: Client): string {
  return forClient((ERROR_TEXT as Record<string, string>)[code] ?? VIEW_SWITCH_TEXT[code] ?? FALLBACK, client, code);
}
/**
 * `errorText`, except that `too_many_chats` shows the server's own sentence when there is one: it names how many chats are
 * working. The server builds that sentence itself (no user input in it); without one the fixed text shows.
 */
export function errorTextWith(code: string, serverText: unknown, client?: Client): string {
  // A Codex chat's `no_conversation` says why and where to go instead; Claude's keeps the fixed sentence.
  const own = code === "too_many_chats" || code === "sw_refused" || (code === "no_conversation" && client === "codex");
  return own && typeof serverText === "string" && serverText.trim() !== "" ? serverText : errorText(code, client);
}
export function endText(reason: string | undefined, client?: Client): string {
  return forClient(reason ? (END_TEXT as Record<string, string>)[reason] ?? "The chat has ended." : "The chat has ended.", client);
}
export function pasteText(code: string): string {
  return PASTE_TEXT[code] ?? "The image could not be added.";
}

/** Refusals of the WebSocket upgrade that never change by waiting: the reconnect schedule stops on them (E-3). */
const FINAL_UPGRADE = new Set(["task_not_found", "task_cwd_unresolvable", "folder_not_trusted", "chat_disabled", "operator_route_refused", "task_view_terminal"]);

export interface UpgradeRefusal { code: string; text: string; final: boolean }

/** The answer of a plain GET of the socket route after a failed connect: a known refusal, or null (transient). */
export function parseUpgradeRefusal(status: number, body: unknown): UpgradeRefusal | null {
  if (status < 400 || typeof body !== "object" || body === null) return null;
  const { error, reason } = body as { error?: unknown; reason?: unknown };
  if (typeof error !== "string" || !FINAL_UPGRADE.has(error)) return null;
  let text = errorText(error);
  if (error === "operator_route_refused") text = ORIGIN_REASON_TEXT[typeof reason === "string" ? reason : ""] ?? "This page is not allowed to open a chat.";
  return { code: error, text, final: true };
}
