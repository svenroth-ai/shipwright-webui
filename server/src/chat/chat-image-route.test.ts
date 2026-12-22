/*
 * chat-image-route.test.ts — GET /api/chat/:taskId/image/:name (FR-01.86 unit 3a: E-1, E-2, R-7, R-8, R-9).
 * Every refusal of the file is one 404 with no body; the origin half is replaced by the Sec-Fetch-Site rule.
 */
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync, ftruncateSync, openSync, closeSync, rmSync, realpathSync } from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import path from "node:path";

import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";

import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { MAX_IMAGE_BYTES, PASTED_IMAGE_NAME, PASTES_DIR, savePastedImage } from "../terminal/image-paste.js";
import { imageInPastes, resolveInPastes } from "./chat-image-check.js";
import { createChatGuard } from "./chat-guard.js";
import { mountImageRoute } from "./chat-image-route.js";
import { harness } from "./chat-test-deps.js";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const NAME = "img-1766400000000-0123abcd.png";
const OWN = "http://localhost:3847";
const policy = (mode: TrustedOriginPolicy["mode"] = "loopback"): TrustedOriginPolicy => ({ mode, isAllowed: (o) => mode === "any" || o === OWN, isOwnOrigin: (o) => o === OWN, describe: () => "t" });

const cleanup: string[] = [];
afterEach(() => { while (cleanup.length) rmSync(cleanup.pop()!, { recursive: true, force: true }); });

function setup(view: "chat" | "terminal" | undefined = "chat", mode: TrustedOriginPolicy["mode"] = "loopback") {
  const h = harness();
  const dir = path.join(h.cwd, PASTES_DIR);
  mkdirSync(dir, { recursive: true });
  const otherCwd = mkdtempSync(path.join(os.tmpdir(), "chat-image-other-"));
  cleanup.push(h.cwd, otherCwd);
  const otherDir = path.join(otherCwd, PASTES_DIR);
  mkdirSync(otherDir, { recursive: true });
  h.tasks.set("t2", { ...h.tasks.get("t1")!, taskId: "t2", cwd: otherCwd });
  h.deps.pastesDir = (task) => ({ dir: task.taskId === "t2" ? otherDir : dir, central: false });
  const app = new Hono();
  app.use("/api/chat/*", createChatGuard({ policy: policy(mode), audit: () => {}, taskView: async () => view }));
  mountImageRoute(app, h.deps);
  const get = (taskId: string, name: string, headers: Record<string, string> = {}) => app.request(`/api/chat/${taskId}/image/${name}`, { headers });
  return { h, dir, otherDir, get };
}
const expectRefused404 = async (res: Response) => { expect(res.status).toBe(404); expect(await res.text()).toBe(""); };

describe("the image read route", () => {
  // @covers FR-01.86
  it.skipIf(process.platform === "win32")("a FIFO with a valid name is refused with the one 404 and does not block (no mkfifo on Windows)", async () => {
    const { dir, get } = setup();
    execFileSync("mkfifo", [path.join(dir, NAME)]);
    await expectRefused404(await get("t1", NAME));
  });

  // @covers FR-01.86
  it("the folder check hands back the one resolved path that is then opened, and null outside the folder", () => {
    const { dir } = setup();
    writeFileSync(path.join(dir, NAME), PNG);
    expect(resolveInPastes(dir, path.join(dir, NAME))).toBe(realpathSync(path.join(dir, NAME)));
    expect(resolveInPastes(dir, path.join(dir, "..", NAME))).toBeNull();
    expect(resolveInPastes(dir, dir)).toBeNull();
  });

  // @covers FR-01.86
  it("serves a pasted image with the type from its bytes and the safe headers", async () => {
    const { dir, get } = setup();
    writeFileSync(path.join(dir, NAME), PNG);
    const res = await get("t1", NAME);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(res.headers.get("content-disposition")).toBe("inline");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
  });

  // @covers FR-01.86
  it("the type comes from the magic bytes, never from the name", async () => {
    const { dir, get } = setup();
    writeFileSync(path.join(dir, NAME), JPEG);
    expect((await get("t1", NAME)).headers.get("content-type")).toBe("image/jpeg");
  });

  // @covers FR-01.86
  it("the strict name matches what savePastedImage writes (R-7)", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "chat-image-save-"));
    cleanup.push(root);
    const png = Uint8Array.from([...PNG, 0, 0, 0, 0]);
    const saved = await savePastedImage({ cwd: root, bytes: png, keepLast: 20 });
    expect(PASTED_IMAGE_NAME.test(path.basename(saved.absolutePath))).toBe(true);
    const jpeg = await savePastedImage({ cwd: root, bytes: JPEG, keepLast: 20 });
    expect(PASTED_IMAGE_NAME.test(path.basename(jpeg.absolutePath))).toBe(true);
  });

  // @covers FR-01.86
  it.each([["a name outside the pattern", "photo.png"], ["a traversal", "..%2F..%2Fsecret.png"], ["a name with a path", "x%2Fimg-1766400000000-0123abcd.png"], ["upper-case hex", "img-1766400000000-0123ABCD.png"], ["a short time", "img-17664000000-0123abcd.png"], ["an extension not written", "img-1766400000000-0123abcd.jpeg"], ["a backslash", "..%5Cimg-1766400000000-0123abcd.png"]])("%s is one empty 404", async (_label, name) => {
    const { get } = setup();
    await expectRefused404(await get("t1", name));
  });

  // @covers FR-01.86
  it("an unknown task, a file that is gone and a folder with the name are the same empty 404", async () => {
    const { dir, get } = setup();
    await expectRefused404(await get("nope", NAME));
    await expectRefused404(await get("t1", NAME));
    mkdirSync(path.join(dir, NAME));
    await expectRefused404(await get("t1", NAME));
  });

  // @covers FR-01.86
  it("an image of another task's folder is not served for this task (R-8: the folder is the task's own project)", async () => {
    const { otherDir, get } = setup();
    writeFileSync(path.join(otherDir, NAME), PNG);
    await expectRefused404(await get("t1", NAME));
    expect((await get("t2", NAME)).status).toBe(200);
  });

  // @covers FR-01.86
  it("a link that leaves the pastes folder is refused", async () => {
    const { dir, h, get } = setup();
    const outside = path.join(h.cwd, "outside.png");
    writeFileSync(outside, PNG);
    try {
      symlinkSync(outside, path.join(dir, NAME), "file");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EPERM") throw err;
      // Windows without the symlink right: a junction folder inside the pastes folder is the same escape for the folder guard.
      mkdirSync(path.join(h.cwd, "elsewhere"));
      writeFileSync(path.join(h.cwd, "elsewhere", NAME), PNG);
      symlinkSync(path.join(h.cwd, "elsewhere"), path.join(dir, "sub"), "junction");
      expect(imageInPastes(dir, path.join(dir, "sub", NAME))).toBe(false);
      return;
    }
    await expectRefused404(await get("t1", NAME));
  });

  // @covers FR-01.86
  it("a file over the 8 MiB cap and a file whose bytes are no image are refused", async () => {
    const { dir, get } = setup();
    const big = path.join(dir, NAME);
    writeFileSync(big, PNG);
    const fd = openSync(big, "r+");
    ftruncateSync(fd, MAX_IMAGE_BYTES + 1);
    closeSync(fd);
    await expectRefused404(await get("t1", NAME));
    const text = "img-1766400000001-0123abcd.png";
    writeFileSync(path.join(dir, text), "this is not an image at all");
    await expectRefused404(await get("t1", text));
  });
});

describe("the image read route's guard (R-9)", () => {
  const seed = (dir: string) => writeFileSync(path.join(dir, NAME), PNG);

  // @covers FR-01.86
  it("is served with no Origin and no Sec-Fetch-Site (a phone over plain http), and with same-origin or none", async () => {
    const { dir, get } = setup();
    seed(dir);
    expect((await get("t1", NAME)).status).toBe(200);
    expect((await get("t1", NAME, { "sec-fetch-site": "same-origin" })).status).toBe(200);
    expect((await get("t1", NAME, { "sec-fetch-site": "none" })).status).toBe(200);
  });

  // @covers FR-01.86
  it("refuses cross-site and same-site requests from another website", async () => {
    const { dir, get } = setup();
    seed(dir);
    expect((await get("t1", NAME, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await get("t1", NAME, { "sec-fetch-site": "same-site" })).status).toBe(403);
  });

  // @covers FR-01.86
  it("is off while the setting is not chat and while any origin is trusted", async () => {
    const off = setup("terminal");
    seed(off.dir);
    expect((await off.get("t1", NAME)).status).toBe(403);
    const any = setup("chat", "any");
    seed(any.dir);
    expect((await any.get("t1", NAME)).status).toBe(403);
  });
});
