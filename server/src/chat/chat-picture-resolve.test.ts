/*
 * chat-picture-resolve.test.ts — the task limit seen from the items (FR-01.86): a rebuild never removes a picture, no item
 * names a file that is gone, and the folder is asked for once per call.
 */
import { mkdirSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { commitHistoryPictures, resolvePictures } from "./chat-picture-resolve.js";
import { PNG, pictureHarness, sentName } from "./chat-picture-test-fixtures.js";
import { TASK_PICTURES_LIMIT_BYTES } from "./chat-pictures.js";
import { TASK_UUID } from "./chat-test-deps.js";
import type { ChatItem } from "./chat-types.js";

let h: ReturnType<typeof pictureHarness>;
beforeEach(() => { h = pictureHarness(); });
afterEach(() => rmSync(h.cwd, { recursive: true, force: true }));

type Tool = Extract<ChatItem, { kind: "tool" }>;
const job = (toolUseId: string, paths: string[]) => ({ kind: "sent" as const, itemId: toolUseId, toolUseId, paths });
/** A stored picture that fills the task limit but for `free` bytes. */
function fill(name: string, free = 0) {
  mkdirSync(h.folder, { recursive: true });
  writeFileSync(path.join(h.folder, name), PNG);
  truncateSync(path.join(h.folder, name), TASK_PICTURES_LIMIT_BYTES - free);
}

describe("the task limit and a rebuild", () => {
  // @covers FR-01.86
  it("a rebuild removes nothing: the newest stored picture survives and a missing old one is a name line", async () => {
    fill(sentName("new"), 10);
    const items: ChatItem[] = ["old", "new"].map((id) => ({ kind: "tool", id, name: "SendUserFile", input: {}, status: "done" }));
    await commitHistoryPictures(h.deps, "t1", TASK_UUID, items, [job("old", [h.shot]), job("new", [h.shot])]);
    expect(h.files()).toEqual([sentName("new")]);
    expect((items[0] as Tool).sent).toEqual([{ name: "shot.png" }]);
    expect((items[1] as Tool).sent).toEqual([{ name: "shot.png", file: sentName("new") }]);
  });

  // @covers FR-01.86
  it("a stored picture that a live copy removed on the way is not named", async () => {
    fill(sentName("first"), 10);
    const patches = await resolvePictures(h.deps, "t1", TASK_UUID, [job("first", [h.shot]), job("second", [h.shot])]);
    expect(h.files()).toEqual([sentName("second")]);
    expect(patches.map((p) => p.patch.sent)).toEqual([[{ name: "shot.png" }], [{ name: "shot.png", file: sentName("second") }]]);
  });

  // @covers FR-01.86
  it("asks for the task's folder once, however many pictures the call has", async () => {
    const picturesDir = vi.fn(h.deps.picturesDir);
    await resolvePictures({ ...h.deps, picturesDir }, "t1", TASK_UUID, [job("s1", [h.shot, h.shot, h.notes]), job("s2", [h.shot])]);
    expect(h.files()).toHaveLength(3);
    expect(picturesDir).toHaveBeenCalledTimes(1);
  });
});
