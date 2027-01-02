/*
 * chat-older-route.test.ts — POST /api/chat/:taskId/older and what the snapshot says about it (FR-01.86).
 */
import { readFileSync, rmSync, statSync } from "node:fs";

import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";

import type { TrustedOriginPolicy } from "../lib/resolveTrustedOrigins.js";
import { createChatGuard } from "./chat-guard.js";
import { loadHistory } from "./chat-history-load.js";
import { ChatManager } from "./chat-manager.js";
import { cleanup, file, json, label, removeFiles, user } from "./chat-older-fixtures.js";
import { harness } from "./chat-test-deps.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";
import { createChatRoutes } from "./routes.js";

afterEach(removeFiles);

const OWN = "http://localhost:3847";
const policy: TrustedOriginPolicy = { mode: "loopback", isAllowed: (o) => o === OWN, isOwnOrigin: (o) => o === OWN, describe: () => "t" };

async function setup(opts: { lines?: string[]; windowBytes?: number; view?: "chat" | "terminal"; task?: object } = {}) {
  const h = harness(opts.task);
  const f = file(opts.lines ?? Array.from({ length: 30 }, (_, n) => user(`message ${n}`)));
  cleanup.push(h.cwd);
  h.deps.findSession = async () => ({ mtimeMs: 1, sizeBytes: statSync(f.path).size, path: f.path });
  h.deps.historyWindowBytes = opts.windowBytes ?? 200;
  const manager = new ChatManager(h.deps);
  const app = new Hono();
  createChatRoutes({ manager, deps: h.deps, guard: createChatGuard({ policy, audit: () => {}, taskView: async () => opts.view ?? "chat" }), upgradeWebSocket: (() => async () => undefined) as never, centralRootFor: () => null })(app);
  const loaded = await loadHistory(h.deps, "uuid");
  const older = loaded.status === "loaded" ? loaded.older : null;
  const post = (body: unknown, o: { taskId?: string; headers?: Record<string, string> } = {}) => {
    const raw = typeof body === "string" ? body : JSON.stringify(body);
    return app.request(`/api/chat/${o.taskId ?? "t1"}/older`, { method: "POST", body: raw, headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(raw)), ...(o.headers ?? { origin: OWN, "sec-fetch-site": "same-origin" }) } });
  };
  return { h, f, app, post, manager, older: older!, seeded: loaded.items };
}
const errorOf = async (res: Response) => [res.status, ((await res.json()) as { error?: string }).error];

describe("POST /api/chat/:taskId/older", () => {
  // @covers FR-01.86
  it("answers the older sections down to the beginning, without a gap or a repeat, and only reads the file", async () => {
    const s = await setup();
    const raw = readFileSync(s.f.path);
    const mtime = statSync(s.f.path).mtimeMs;
    let items = s.seeded;
    let before: number | null = s.older.before;
    while (before !== null) {
      const res = await s.post({ before, token: s.older.token });
      expect(res.status).toBe(200);
      const page = (await res.json()) as { items: ChatItem[]; before: number | null };
      items = [...page.items, ...items];
      before = page.before;
    }
    expect(items.map(label)).toEqual(Array.from({ length: 30 }, (_, n) => `message ${n}`));
    expect(readFileSync(s.f.path).equals(raw)).toBe(true);
    expect(statSync(s.f.path).mtimeMs).toBe(mtime);
  });

  // @covers FR-01.86
  it("never starts a Claude process", async () => {
    const s = await setup();
    await s.post({ before: s.older.before, token: s.older.token });
    expect(s.h.children).toHaveLength(0);
    expect(s.manager.isLive("t1")).toBe(false);
  });

  // @covers FR-01.86
  it("may read a closed task", async () => {
    const s = await setup({ task: { state: "done" } });
    expect((await s.post({ before: s.older.before, token: s.older.token })).status).toBe(200);
  });

  // @covers FR-01.86
  it("refuses a foreign or missing Origin and accepts the own Origin without Sec-Fetch-Site (plain http on a phone)", async () => {
    const s = await setup();
    const ask = { before: s.older.before, token: s.older.token };
    for (const headers of [{ origin: "https://evil.example" }, {} as Record<string, string>, { origin: OWN, "sec-fetch-site": "cross-site" }]) {
      const res = await s.post(ask, { headers });
      expect(res.status).toBe(403);
      expect(await res.text()).not.toContain("message");
    }
    expect((await s.post(ask, { headers: { origin: OWN } })).status).toBe(200);
  });

  // @covers FR-01.86
  it("refuses while the chat setting is off", async () => {
    const s = await setup({ view: "terminal" });
    expect(await errorOf(await s.post({ before: 10, token: "t" }))).toEqual([403, "chat_disabled"]);
  });

  // @covers FR-01.86
  it("refuses an unknown task", async () => {
    const s = await setup();
    expect(await errorOf(await s.post({ before: 10, token: "t" }, { taskId: "nope" }))).toEqual([404, "task_not_found"]);
  });

  // @covers FR-01.86
  it.each([
    ["a folder that is gone", { cwd: "/does/not/exist" }, [404, "task_cwd_unresolvable"]],
    ["a task switched to the terminal", { view: "terminal" }, [409, "task_view_terminal"]],
    ["a claimed task", { claimToken: "x" }, [409, "assistant_task"]],
    ["a Codextender task", { runtime: "codex", codexIntegrationMode: "codextender" }, [409, "codex_task"]],
  ])("refuses %s", async (_n, over, want) => {
    const s = await setup();
    s.h.tasks.set("t1", { ...s.h.tasks.get("t1")!, ...over } as never);
    expect(await errorOf(await s.post({ before: s.older.before, token: s.older.token }))).toEqual(want);
  });

  // @covers FR-01.86
  it("refuses an untrusted folder", async () => {
    const s = await setup();
    s.h.state.trusted = false;
    expect(await errorOf(await s.post({ before: s.older.before, token: s.older.token }))).toEqual([403, "folder_not_trusted"]);
  });

  // @covers FR-01.86
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 2, "12", null, undefined])("refuses the cursor %s with 400", async (before) => {
    const s = await setup();
    expect(await errorOf(await s.post({ before, token: s.older.token }))).toEqual([400, "invalid_body"]);
  });

  // @covers FR-01.86
  it("refuses a body that is not the two fields", async () => {
    const s = await setup();
    for (const body of ["not json", "null", { before: 5 }, { before: 5, token: "" }, { before: 5, token: "x".repeat(65) }]) {
      expect((await s.post(body)).status).toBe(400);
    }
    expect((await s.post("x".repeat(2000))).status).toBe(413);
  });

  // @covers FR-01.86
  it("says the history changed for another token, a cursor past the end and a cursor inside a line", async () => {
    const s = await setup();
    const { before, token } = s.older;
    for (const ask of [{ before, token: "0000000000000000" }, { before: s.f.size + 1, token }, { before: before - 1, token }]) {
      expect(await errorOf(await s.post(ask))).toEqual([409, "history_changed"]);
    }
  });

  // @covers FR-01.86
  it("says so when the session file is gone, and when the read does not finish in time", async () => {
    const s = await setup();
    const ask = { before: s.older.before, token: s.older.token };
    rmSync(s.f.path);
    s.h.deps.findSession = async () => null;
    expect(await errorOf(await s.post(ask))).toEqual([404, "history_missing"]);
    s.h.deps.findSession = () => new Promise(() => undefined);
    s.h.deps.historyTimeoutMs = 20;
    expect(await errorOf(await s.post(ask))).toEqual([503, "history_timeout"]);
  });

  // @covers FR-01.86
  it("one limit covers the whole request: a task refresh that stalls ends in history_timeout @FR-01.86", async () => {
    const s = await setup();
    s.h.deps.refreshTask = () => new Promise(() => undefined);
    s.h.deps.historyTimeoutMs = 20;
    expect(await errorOf(await s.post({ before: s.older.before, token: s.older.token }))).toEqual([503, "history_timeout"]);
  });

  // @covers FR-01.86
  it("walks on through windows without anything to show, at most four of them", async () => {
    const meta = (n: number) => json({ type: "queue-operation", pad: "p".repeat(60), n });
    const s = await setup({ lines: [user("start"), ...Array.from({ length: 20 }, (_, n) => meta(n)), user("end")], windowBytes: 200 });
    const res = await s.post({ before: s.older.before, token: s.older.token });
    const page = (await res.json()) as { items: ChatItem[]; before: number };
    expect(page.items).toEqual([]);
    expect(page.before).toBeGreaterThan(0);
    expect(page.before).toBeLessThan(s.older.before - 3 * 100);
  });
});

describe("the snapshot says where the older conversation ends", () => {
  const snapshotOf = async (windowBytes: number) => {
    const s = await setup({ windowBytes });
    const frames: ChatServerFrame[] = [];
    await s.manager.attachWhenReady("t1", (f) => frames.push(f));
    return { snapshot: frames.at(-1) as Extract<ChatServerFrame, { type: "snapshot" }>, older: s.older };
  };

  // @covers FR-01.86
  it("carries the offset and the token with the seeded items", async () => {
    const { snapshot, older } = await snapshotOf(200);
    expect(snapshot.olderBefore).toBe(older.before);
    expect(snapshot.olderToken).toBe(older.token);
    expect(snapshot.items.length).toBeGreaterThan(0);
  });

  // @covers FR-01.86
  it("carries null when the whole conversation is shown", async () => {
    const { snapshot } = await snapshotOf(1_000_000);
    expect(snapshot).toMatchObject({ olderBefore: null, olderToken: null });
  });
});
