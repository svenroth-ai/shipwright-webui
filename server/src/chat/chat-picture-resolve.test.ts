/*
 * chat-picture-resolve.test.ts — the task limit seen from the items (FR-01.86): a rebuild never removes a picture, no item
 * names a file that is gone, and the folder is asked for once per call.
 */
import { mkdirSync, rmSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_IMAGE_BYTES } from "../terminal/image-paste.js";
import { commitHistoryPictures, resolvePictures } from "./chat-picture-resolve.js";
import { mountPictureRoute } from "./chat-picture-route.js";
import { B64, PNG, pictureHarness, sentName } from "./chat-picture-test-fixtures.js";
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
    // As many pictures of the largest valid size as fill the limit exactly; "new" is the youngest.
    const ids = Array.from({ length: TASK_PICTURES_LIMIT_BYTES / MAX_IMAGE_BYTES - 1 }, (_, i) => `kept${i}`).concat("new");
    mkdirSync(h.folder, { recursive: true });
    ids.forEach((id, i) => {
      const file = path.join(h.folder, sentName(id));
      writeFileSync(file, PNG);
      truncateSync(file, MAX_IMAGE_BYTES);
      utimesSync(file, new Date(Date.UTC(2020, 0, 1, 0, i)), new Date(Date.UTC(2020, 0, 1, 0, i)));
    });
    const items: ChatItem[] = ["old", "new"].map((id) => ({ kind: "tool", id, name: "SendUserFile", input: {}, status: "done" }));
    await commitHistoryPictures(h.deps, "t1", TASK_UUID, items, [job("old", [h.shot]), job("new", [h.shot])]);
    expect(h.files()).toEqual(ids.map((id) => sentName(id)).sort());
    expect((items[0] as Tool).sent).toEqual([{ name: "shot.png" }]);
    expect((items[1] as Tool).sent).toEqual([{ name: "shot.png", file: sentName("new") }]);
    const app = new Hono();
    mountPictureRoute(app, h.deps);
    const served = await app.request(`/api/chat/t1/picture/${sentName("new")}`);
    expect([served.status, (await served.arrayBuffer()).byteLength]).toEqual([200, MAX_IMAGE_BYTES]);
  });

  // @covers FR-01.86
  it("a folder that cannot be resolved still gives name lines and null entries", async () => {
    const jobs = [job("s1", [h.shot]), { kind: "result" as const, itemId: "r1", toolUseId: "r1", images: [B64] }];
    for (const picturesDir of [() => null, () => { throw new Error("no data folder"); }]) {
      const patches = await resolvePictures({ ...h.deps, picturesDir }, "t1", TASK_UUID, jobs);
      expect(patches.map((p) => p.patch)).toEqual([{ sent: [{ name: "shot.png" }] }, { resultPictures: [null] }]);
    }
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
