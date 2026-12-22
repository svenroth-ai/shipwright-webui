/*
 * chat-limits.ts — every cap of the chat engine in one place (FR-01.86, E-13).
 * A session is a long-lived child process and a stream the browser reads, so
 * nothing in it may grow without a bound.
 */
import { CHAT_INBOUND_FRAME_BYTES } from "./chat-types.js";

export const CHAT_LIMITS = {
  /** One tool-result body per item. */
  toolResultBytes: 64 * 1024,
  /** All item bodies of a session together; past it the oldest tool bodies become stubs. */
  sessionBudgetBytes: 8 * 1024 * 1024,
  /** One stdout line; an oversize line becomes a diagnostic and the reader resyncs at the next newline. */
  stdoutLineBytes: 4 * 1024 * 1024,
  /** The stderr ring kept for the "process ended" notice. */
  stderrBytes: 16 * 1024,
  /** One inbound WebSocket frame, checked before it is parsed. */
  inboundFrameBytes: CHAT_INBOUND_FRAME_BYTES,
  /**
   * A client whose send buffer stays over this is closed. A snapshot carries the WHOLE retained conversation
   * (at most `sessionBudgetBytes`, larger once JSON-escaped), so this is three times the budget: attaching to a
   * full session must never trip the slow-client close (pinned by chat-budget.test.ts).
   */
  clientBufferBytes: 24 * 1024 * 1024,
  /** A diagnostic keeps at most this much of the offending line. */
  diagnosticSampleChars: 200,
  /** At most this many diagnostic notices are kept as items; the rest are only counted. */
  diagnosticItems: 20,
  /** An answer or a user text. */
  textChars: 100_000,
} as const;

/** Default idle limit (no client, no turn, no pending request): 24 h, so work begun at night is still open the next day (E-11, R-5). */
export const DEFAULT_CHAT_IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/** Default limit on chats running at once (unit 4c): each is one Claude process. */
export const DEFAULT_CHAT_MAX_PROCESSES = 15;

/** `SHIPWRIGHT_CHAT_MAX_PROCESSES`: a positive integer; anything else (missing, zero, negative, not a number) means the default (E-5). */
export function chatMaxProcesses(env: NodeJS.ProcessEnv): number {
  const raw = (env.SHIPWRIGHT_CHAT_MAX_PROCESSES ?? "").trim();
  const n = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : 0;
  return Number.isSafeInteger(n) && n > 0 ? n : DEFAULT_CHAT_MAX_PROCESSES;
}

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}...`;
}

/** Cut `text` to `maxBytes` of UTF-8 without splitting a character; reports whether it was cut. */
export function clipBytes(text: string, maxBytes: number): { text: string; truncated: boolean } {
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return { text, truncated: false };
  let cut = Buffer.from(text, "utf8").subarray(0, maxBytes).toString("utf8");
  if (cut.endsWith("\uFFFD")) cut = cut.slice(0, -1);
  return { text: `${cut}\n[truncated: the result was longer than ${Math.round(maxBytes / 1024)} KiB]`, truncated: true };
}
