/*
 * chat-continue-limit.ts — how often a chat may be continued without the user (FR-01.86). The record keeps the TIMES of the
 * automatic continues since the chat's last real user message; only such a message empties the list. A finished turn does
 * not: a turn Claude starts by itself after a background task would otherwise count from the start again, for ever.
 */
export const MAX_CONTINUES_PER_HOUR = 2;
export const MAX_CONTINUES_TOTAL = 6;
export const CONTINUE_WINDOW_MS = 60 * 60_000;

/** A time in the future (the clock was set back) counts as recent, like one of now: it gives no extra allowance. */
export function mayContinue(times: readonly number[] | undefined, now: number): boolean {
  if (!times) return true;
  const recent = times.filter((t) => now - t < CONTINUE_WINDOW_MS).length;
  return recent < MAX_CONTINUES_PER_HOUR && times.length < MAX_CONTINUES_TOTAL;
}

/**
 * The list as read from the file. A record of an earlier build holds only a number (`continued`): it is read as that many
 * continues at the entry's last known time, the reading that allows less.
 */
export function continueTimes(times: unknown, count: unknown, at: number): number[] {
  if (Array.isArray(times)) return times.filter((t): t is number => typeof t === "number").slice(-MAX_CONTINUES_TOTAL);
  const n = typeof count === "number" && count > 0 ? Math.min(Math.floor(count), MAX_CONTINUES_TOTAL) : 0;
  return Array.from({ length: n }, () => at);
}
