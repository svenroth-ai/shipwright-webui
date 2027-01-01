/*
 * routes/org-watcher-answer-file.ts — the full text of a watcher's proposed answer, for the Inbox (wake-session WU 5,
 * FR-01.79: "a watcher answer longer than the preview shows its full text, its length and its hash before Approve").
 *
 * The item in leadwright.json holds only a preview (600 characters, in its reason) plus `answerLength` and
 * `answerSha256` (Leadwright 3B, e5ea56f). The text itself is kept beside the item by the daemon in
 * `<leadsRoot>/<assistant>/watcher-answers/<item id>.json` as `{ taskId, turnRef, answer }`
 * (Leadwright `daemon/watcher-send.ts`, `watcherAnswerPath`). This module reads that copy READ-ONLY and returns it only
 * when its UTF-8 sha256 and its length equal the item's: a copy that is missing, torn, replaced or edited reads as null,
 * and the Inbox then holds Approve rather than let the operator approve a cut text. It never writes, never lists a
 * folder, and builds the path only from an assistant id and an item id that match Leadwright's own key patterns, so no
 * other file can be reached.
 */
import { assistantPath } from "../core/leadwright-home-paths.js";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { createHash } from "node:crypto";

const ASSISTANT_RE = /^(?!you$)[a-z0-9][a-z0-9-]*$/;
const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
/** An answer is at most 4000 characters after the route's sanitising; the kept file adds a little JSON. */
const KEPT_FILE_MAX_BYTES = 64 * 1024;

export function readKeptAnswer(
  leadsRoot: string,
  assistant: string,
  itemId: string,
  expect: { answerLength: number | undefined; answerSha256: string | undefined },
): string | null {
  if (expect.answerSha256 === undefined || !ASSISTANT_RE.test(assistant) || !ITEM_ID_RE.test(itemId)) return null;
  const file = assistantPath(leadsRoot, assistant, "watcher-answers", `${itemId}.json`);
  let fd: number | null = null;
  try {
    // One open handle for the size check and the read: no gap in which the file could be swapped (CodeQL js/file-system-race).
    fd = openSync(file, "r");
    const size = fstatSync(fd).size;
    if (size > KEPT_FILE_MAX_BYTES) return null;
    const buf = Buffer.alloc(size);
    const got = readSync(fd, buf, 0, size, 0);
    const v = JSON.parse(buf.subarray(0, got).toString("utf8")) as { answer?: unknown } | null;
    if (v === null || typeof v !== "object" || typeof v.answer !== "string") return null;
    if (createHash("sha256").update(v.answer, "utf8").digest("hex") !== expect.answerSha256) return null;
    if (expect.answerLength !== undefined && v.answer.length !== expect.answerLength) return null;
    return v.answer;
  } catch {
    return null; // absent, unreadable or not JSON: the text cannot be shown
  } finally {
    if (fd !== null) closeSync(fd);
  }
}
