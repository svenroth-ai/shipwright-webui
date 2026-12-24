/*
 * chat-picture-route.test.ts — GET /api/chat/:taskId/picture/:file through the real chat guard (FR-01.86).
 */
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { createChatGuard } from "./chat-guard.js";
import { ChatManager } from "./chat-manager.js";
import { PNG, pictureHarness, pngOf } from "./chat-picture-test-fixtures.js";
import { makeTask } from "./chat-test-deps.js";
import { createChatRoutes } from "./routes.js";

const OWN = "http://localhost:3847";
const policy = (mode: "loopback" | "any" = "loopback"): TrustedOriginPolicy => ({ mode, isAllowed: (o) => o === OWN, isOwnOrigin: (o) => o === OWN, describe: () => "t" });
const NAME = `${"c".repeat(32)}.png`;

let h: ReturnType<typeof pictureHarness>;
beforeEach(() => { h = pictureHarness(); mkdirSync(h.folder, { recursive: true }); writeFileSync(path.join(h.folder, NAME), PNG); });
afterEach(() => rmSync(h.cwd, { recursive: true, force: true }));

function app(view: "chat" | "terminal" = "chat", mode: "loopback" | "any" = "loopback") {
  const hono = new Hono();
  createChatRoutes({ manager: new ChatManager(h.deps), deps: h.deps, guard: createChatGuard({ policy: policy(mode), audit: () => {}, taskView: async () => view }), upgradeWebSocket: (() => async () => undefined) as never, centralRootFor: () => null })(hono);
  return (url: string, init: { method?: string; headers?: Record<string, string> } = {}) => hono.request(url, init);
}
const URL_ = `/api/chat/t1/picture/${NAME}`;
async function expectMissing(res: Response) {
  expect(res.status).toBe(404);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.text()).toBe("");
}

describe("the picture route", () => {
  // @covers FR-01.86
  it("serves the stored picture with the fixed headers, without Origin and without Sec-Fetch-Site", async () => {
    const res = await app()(URL_);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
  });

  // @covers FR-01.86
  it("answers a missing picture, another task's picture, a wrong name, a non-picture and an oversized file alike", async () => {
    h.tasks.set("t2", makeTask({ taskId: "t2" }, h.cwd));
    const text = `${"d".repeat(32)}.png`;
    const big = `${"e".repeat(32)}.png`;
    writeFileSync(path.join(h.folder, text), "not a picture at all");
    writeFileSync(path.join(h.folder, big), pngOf(8 * 1024 * 1024 + 1));
    writeFileSync(path.join(h.folder, "plain.png"), PNG);
    const get = app();
    for (const url of [`/api/chat/t2/picture/${NAME}`, `/api/chat/nobody/picture/${NAME}`, `/api/chat/t1/picture/${"f".repeat(32)}.png`, `/api/chat/t1/picture/${text}`, `/api/chat/t1/picture/${big}`]) await expectMissing(await get(url));
    for (const name of ["plain.png", `${"c".repeat(31)}.png`, `${"C".repeat(32)}.png`, `${"c".repeat(32)}.svg`]) {
      await expectMissing(await get(`/api/chat/t1/picture/${name}`, { headers: { origin: OWN, "sec-fetch-site": "same-origin" } }));
    }
  });

  // @covers FR-01.86
  it("refuses a file link in the folder that leads out of it", async (ctx) => {
    const name = `${"9".repeat(32)}.png`;
    try {
      symlinkSync(h.shot, path.join(h.folder, name), "file");
    } catch {
      return ctx.skip();
    }
    await expectMissing(await app()(`/api/chat/t1/picture/${name}`));
  });

  // @covers FR-01.86
  it("keeps every other half of the guard: cross-site, same-site, chat off, any origin", async () => {
    for (const site of ["cross-site", "same-site"]) expect((await app()(URL_, { headers: { "sec-fetch-site": site } })).status).toBe(403);
    expect((await app("terminal")(URL_)).status).toBe(403);
    expect((await app("chat", "any")(URL_)).status).toBe(403);
    expect((await app()(URL_, { headers: { "sec-fetch-site": "none" } })).status).toBe(200);
  });

  // @covers FR-01.86
  it("a POST and near-miss paths without Origin stay under the operator guard", async () => {
    const get = app();
    expect((await get(URL_, { method: "POST" })).status).toBe(403);
    for (const url of [`/api/chat/t1/picture/plain.png`, `${URL_}/x`, `/api/chat/t1/pictures/${NAME}`, `/api/chat/t1/picture/${NAME}x`]) expect((await get(url)).status, url).toBe(403);
  });
});
