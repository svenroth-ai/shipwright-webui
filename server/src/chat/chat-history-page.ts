/*
 * chat-history-page.ts — one section of the earlier conversation (FR-01.86): the window of the file that ends at
 * a line start (or at EOF, for the seed), mapped to items, and where the next older section ends. The seed and
 * the older pages share it, so they cut on the same whole lines and name items the same way.
 */
import { historyId, mapHistory } from "./chat-history.js";
import { readWindow, type RangeReader } from "./chat-history-window.js";
import type { PictureJob } from "./chat-picture-calls.js";
import type { ChatItem } from "./chat-types.js";

export const OVERSIZED_TEXT = "One message was too large to show.";

export interface HistorySection {
  items: ChatItem[];
  /** Where the next older section ends (a line start), or null at the beginning of the file. */
  before: number | null;
  /** The last turn of the file was cut off (only ever true for the section that ends at EOF). */
  interrupted: boolean;
  /** Server-side only (raw paths, image data): whoever shows the items commits these first and never sends them on. */
  pictures: PictureJob[];
}

export async function historySection(
  read: RangeReader,
  o: { anchorEnd: number; end: number; windowBytes: number; now: number },
): Promise<HistorySection> {
  const w = await readWindow(read, o.anchorEnd, o.end, o.windowBytes);
  if (w.oversizedAt !== null) {
    return { items: [{ kind: "notice", id: historyId(w.oversizedAt, 0), text: OVERSIZED_TEXT, level: "info" }], before: w.oversizedAt > 0 ? w.oversizedAt : null, interrupted: false, pictures: [] };
  }
  const mapped = mapHistory(w.lines, { now: o.now, endsAtFileEnd: o.end === Number.POSITIVE_INFINITY });
  const before = mapped.cutAt ?? w.start;
  return { items: mapped.items, before: before > 0 ? before : null, interrupted: mapped.interrupted, pictures: mapped.pictures };
}
