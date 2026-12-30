/*
 * chat-history-older.ts — one older section of Claude's session file (FR-01.86), for chat-older-route.ts
 * through the driver. It only reads the file (DO-NOT #1).
 */
import type { OlderAnswer, OlderDeps } from "./chat-driver.js";
import { HISTORY_TAIL_BYTES } from "./chat-history-load.js";
import { historySection } from "./chat-history-page.js";
import { historyToken, rangeReaderOf } from "./chat-history-window.js";

/** The most windows one request walks back through when they hold nothing to show. */
export const MAX_EMPTY_WINDOWS = 4;

export async function olderClaudePage(deps: OlderDeps, sessionUuid: string, ask: { before: number; token: string }, deadline: number): Promise<OlderAnswer> {
  const loc = await deps.findSession(sessionUuid);
  if (!loc?.path) return { status: 404, error: "history_missing" };
  const read = rangeReaderOf(deps, loc.path);
  if ((await historyToken(read)) !== ask.token) return { status: 409, error: "history_changed" };
  const edge = await read(ask.before - 1, ask.before);
  if (ask.before > edge.size || edge.bytes[0] !== 0x0a) return { status: 409, error: "history_changed" };
  const windowBytes = deps.historyWindowBytes ?? HISTORY_TAIL_BYTES;
  let cursor = ask.before;
  for (let walked = 1; ; walked++) {
    const section = await historySection(read, { anchorEnd: cursor, end: cursor, windowBytes, now: deps.now() });
    if (section.items.length > 0 || section.before === null || walked >= MAX_EMPTY_WINDOWS || deps.now() >= deadline) return { status: 200, section };
    cursor = section.before;
  }
}
