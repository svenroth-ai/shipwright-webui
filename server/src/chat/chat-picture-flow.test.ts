/*
 * chat-picture-flow.test.ts — from a tool result to the pictures on the item (FR-01.86): the live session, the rebuild from the
 * session file (also by a new manager) and the older sections. Only a send call that succeeded gives pictures.
 */
import { rmSync, statSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { measure } from "./chat-budget.js";
import { initLine, resultLine } from "./chat-fake-child.js";
import { createChatGuard } from "./chat-guard.js";
import { mapHistory, turnFinished } from "./chat-history.js";
import { loadHistory } from "./chat-history-load.js";
import { ChatManager } from "./chat-manager.js";
import { file, removeFiles, user } from "./chat-older-fixtures.js";
import { commitHistoryPictures, MAX_NEW_COPIES } from "./chat-picture-resolve.js";
import { callLine, imageBlock, pictureHarness, resultName, resultOf, sentName } from "./chat-picture-test-fixtures.js";
import { parseCliLine } from "./chat-protocol.js";
import { sendAs, TASK_UUID } from "./chat-test-deps.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";
import { createChatRoutes } from "./routes.js";

/** While set, resolving a named file waits for it: a drive that does not answer. */
const hang = vi.hoisted(() => ({ on: null as Promise<void> | null }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, realpath: async (p: string) => { await hang.on; return real.realpath(p); } };
});

let h: ReturnType<typeof pictureHarness>;
afterEach(() => { hang.on = null; });
beforeEach(() => { h = pictureHarness(); });
afterEach(() => { rmSync(h.cwd, { recursive: true, force: true }); removeFiles(); });

type Tool = Extract<ChatItem, { kind: "tool" }>;
const toolOf = (items: ChatItem[], id?: string) => items.find((i): i is Tool => i.kind === "tool" && (id === undefined || i.id === id))!;
const send = (id: string, files: unknown, caption?: string) => callLine(id, "SendUserFile", { files, ...(caption ? { caption } : {}), status: "normal" });
const OWN = "http://localhost:3847";

/** A running chat whose child can be told to print lines. */
async function live() {
  const mgr = new ChatManager(h.deps);
  const frames: ChatServerFrame[] = [];
  await mgr.attachWhenReady("t1", (f) => frames.push(f));
  await sendAs(mgr, "t1", { type: "send", text: "go" });
  const child = h.children[0]!;
  child.line(initLine());
  const session = mgr.sessionOf("t1")!;
  const settle = () => new Promise((r) => setTimeout(r, 60));
  return { mgr, child, session, frames, settle };
}

describe("live", () => {
  // @covers FR-01.86
  it("sets sent and caption in a patch of its own, after the result, once the copies settled", async () => {
    const { child, session, frames, settle } = await live();
    child.line(send("s1", [h.shot, h.notes, path.join(h.scratch, "gone.png")], "Look at this"));
    child.line(resultOf("s1", "1 file sent"));
    await vi.waitFor(() => expect(toolOf(session.items).sent).toBeDefined());
    expect(toolOf(session.items)).toMatchObject({ status: "done", caption: "Look at this", sent: [{ name: "shot.png", file: sentName("s1") }, { name: "notes.png" }, { name: "gone.png" }] });
    const patches = frames.flatMap((f) => (f.type === "item_updated" && f.id === "s1" && f.patch ? [f.patch as Partial<Tool>] : []));
    expect(patches.findIndex((p) => p.status === "done")).toBeLessThan(patches.findIndex((p) => p.sent !== undefined));
    expect(patches.filter((p) => p.sent !== undefined)).toHaveLength(1);
    expect(h.files()).toEqual([sentName("s1")]);
    expect(JSON.stringify(toolOf(session.items).sent)).not.toContain("scratch"); // no path is added
    await settle();
  });

  // @covers FR-01.86
  it("gives nothing for a running, denied or failed send call, or one whose result never came", async () => {
    const { child, session, settle } = await live();
    child.line(send("denied", [h.shot]));
    child.line(resultOf("denied", "The user doesn't want to proceed", true));
    child.line(send("failed", [h.shot]));
    child.line(resultOf("failed", "no such file", true));
    child.line(send("cut", [h.shot]));
    child.line(send("running", [h.shot]));
    await settle();
    expect(session.items.filter((i) => i.kind === "tool" && i.sent !== undefined)).toEqual([]);
    child.line(resultLine()); // the turn ends without their results
    child.line(resultOf("cut", "late"));
    await settle();
    expect(session.items.filter((i) => i.kind === "tool" && i.sent !== undefined)).toEqual([]);
    expect(h.files()).toEqual([]);
  });

  // @covers FR-01.86
  it("a send call whose input is larger than 64 KiB still yields its pictures", async () => {
    const { child, session, settle } = await live();
    child.line(callLine("big", "SendUserFile", { files: [h.shot], note: "w".repeat(80_000) }));
    child.line(resultOf("big"));
    await vi.waitFor(() => expect(toolOf(session.items).sent).toEqual([{ name: "shot.png", file: sentName("big") }]));
    await settle();
  });

  // @covers FR-01.86
  it("a result that carries pictures gets resultPictures in order, null for what cannot be stored; the text stays", async () => {
    const { child, session, settle } = await live();
    child.line(callLine("r1", "Read", { file_path: "shot.png" }));
    child.line(resultOf("r1", [{ type: "text", text: "read" }, imageBlock(), imageBlock(Buffer.from("plain words here").toString("base64"))]));
    await vi.waitFor(() => expect(toolOf(session.items).resultPictures).toBeDefined());
    expect(toolOf(session.items)).toMatchObject({ result: "read\n[image]\n[image]", resultPictures: [resultName("r1"), null] });
    await settle();
  });

  // @covers FR-01.86
  it("the parser hands the image blocks on and keeps the marker", () => {
    const ev = parseCliLine(JSON.stringify(resultOf("r1", [imageBlock("AAAA"), { type: "image", source: { type: "url", url: "x" } }])));
    expect(ev).toMatchObject({ kind: "user_replay", toolResults: [{ content: "[image]\n[image]", images: ["AAAA", ""] }] });
  });

  // @covers FR-01.86
  it("counts the new fields against the session budget", () => {
    const base: Tool = { kind: "tool", id: "x", name: "SendUserFile", input: {}, status: "done" };
    const sent = [{ name: "n".repeat(200), file: "f".repeat(36) }];
    expect(measure({ ...base, sent, caption: "c".repeat(2000), resultPictures: ["p".repeat(36)] }) - measure(base)).toBeGreaterThan(2000 + 200 + 36 + 36);
  });
});

describe("the earlier conversation", () => {
  const lines = (entries: object[]) => entries.map((o, at) => ({ at: at * 100, value: o }));

  // @covers FR-01.86
  it("mapHistory stays pure and returns the jobs of shown, successful calls only, with capped names, files and caption", () => {
    const many = Array.from({ length: 30 }, (_, i) => `/x/${"n".repeat(300)}${i}.png`);
    const big = "w".repeat(80_000);
    const mapped = mapHistory(lines([
      send("s1", many, "c".repeat(3000)), resultOf("s1"),
      send("s2", ["/x/a.png"]), resultOf("s2", "denied", true),
      send("s3", ["/x/a.png"]),
      callLine("s4", "SendUserFile", { files: ["/x/a.png"], note: big }), resultOf("s4"),
      send("s5", "not-an-array"), resultOf("s5"),
    ]));
    expect(mapped.pictures.map((p) => p.toolUseId)).toEqual(["s1", "s4"]);
    expect(mapped.pictures[0]).toMatchObject({ paths: many.slice(0, 20), caption: "c".repeat(2000) });
    expect(mapped.items.every((i) => i.kind !== "tool" || (i.sent === undefined && i.resultPictures === undefined))).toBe(true);
    expect((mapped.items[3] as Tool).inputDropped).toBe(true); // the raw input still gave the paths
    expect(h.files()).toEqual([]);
    expect(mapHistory(lines([send("old", ["/x/a.png"]), resultOf("old"), user("a"), user("b")].map((l) => (typeof l === "string" ? JSON.parse(l) : l))), { maxItems: 2 }).pictures).toEqual([]);
    expect(turnFinished(lines([send("s1", ["/x/a.png"]), resultOf("s1")]))).toBe(false);
  });

  function withSession(entries: (object | string)[]) {
    const f = file(entries.map((e) => (typeof e === "string" ? e : JSON.stringify(e))));
    h.deps.findSession = async () => ({ mtimeMs: 1, sizeBytes: statSync(f.path).size, path: f.path });
    return f;
  }
  const snapshotOf = async (mgr: ChatManager) => {
    const frames: ChatServerFrame[] = [];
    await mgr.attachWhenReady("t1", (f) => frames.push(f));
    return (frames.find((f) => f.type === "snapshot") as { items: ChatItem[] }).items;
  };

  // @covers FR-01.86
  it("the first snapshot holds the pictures, and a new manager finds the stored ones again after the originals are gone", async () => {
    withSession([send("s1", [h.shot], "Shot"), resultOf("s1"), callLine("r1", "Read", {}), resultOf("r1", [imageBlock()])]);
    const first = await snapshotOf(new ChatManager(h.deps));
    expect(toolOf(first, "h-0-0")).toMatchObject({ caption: "Shot", sent: [{ name: "shot.png", file: sentName("s1") }] });
    expect(first.filter((i): i is Tool => i.kind === "tool")[1]!.resultPictures).toEqual([resultName("r1")]);
    rmSync(h.shot);
    const again = await snapshotOf(new ChatManager(h.deps));
    expect(toolOf(again, "h-0-0").sent).toEqual([{ name: "shot.png", file: sentName("s1") }]);
  });

  // @covers FR-01.86
  it("the first open waits at most a second for copies, whatever the read may take", async () => {
    withSession([send("s1", [h.shot]), resultOf("s1")]);
    h.deps.historyTimeoutMs = 20_000;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const started = Date.now();
    hang.on = gate;
    const items = await snapshotOf(new ChatManager(h.deps));
    expect(Date.now() - started).toBeLessThan(2_500);
    expect(toolOf(items).sent).toEqual([{ name: "shot.png" }]);
    hang.on = null;
    release();
    await vi.waitFor(() => expect(h.files()).toEqual([sentName("s1")]));
  });

  // @covers FR-01.86
  it("the live copy and the rebuild agree on the name", async () => {
    const { child, session } = await live();
    child.line(send("s1", [h.shot]));
    child.line(resultOf("s1"));
    await vi.waitFor(() => expect(toolOf(session.items).sent).toBeDefined());
    rmSync(h.shot);
    withSession([send("s1", [h.shot]), resultOf("s1")]);
    expect(toolOf(await snapshotOf(new ChatManager(h.deps))).sent).toEqual(toolOf(session.items).sent);
  });

  // @covers FR-01.86
  it("makes at most 40 new copies per rebuild, the newest ones; a stored one does not count", async () => {
    const items: ChatItem[] = Array.from({ length: 45 }, (_, i) => ({ kind: "tool", id: `h-${i}`, name: "SendUserFile", input: {}, status: "done" }));
    const jobs = items.map((item, i) => ({ kind: "sent" as const, itemId: item.id, toolUseId: `s${i}`, paths: [h.shot] }));
    await commitHistoryPictures(h.deps, "t1", TASK_UUID, items, jobs);
    expect(h.files()).toHaveLength(MAX_NEW_COPIES);
    expect((items[0] as Tool).sent).toEqual([{ name: "shot.png" }]);
    expect((items[44] as Tool).sent).toEqual([{ name: "shot.png", file: sentName("s44") }]);
    await commitHistoryPictures(h.deps, "t1", TASK_UUID, items, jobs);
    expect(h.files()).toHaveLength(45);
  });

  // @covers FR-01.86
  it("the older route commits the pictures before its answer and sends no path, no data and no job list", async () => {
    const data = imageBlock();
    const f = withSession([send("s1", [h.shot]), resultOf("s1"), callLine("r1", "Read", {}), resultOf("r1", [data]), ...Array.from({ length: 60 }, (_, n) => user(`message ${n}`))]);
    h.deps.historyWindowBytes = 3000;
    const manager = new ChatManager(h.deps);
    const hono = new Hono();
    createChatRoutes({ manager, deps: h.deps, guard: createChatGuard({ policy: { mode: "loopback", isAllowed: (o) => o === OWN, isOwnOrigin: (o) => o === OWN, describe: () => "t" }, audit: () => {}, taskView: async () => "chat" }), upgradeWebSocket: (() => async () => undefined) as never, centralRootFor: () => null })(hono);
    const loaded = await loadHistory(h.deps, TASK_UUID);
    let older = loaded.status === "loaded" ? loaded.older : null;
    const items: ChatItem[] = [];
    const bodies: string[] = [];
    let before: number | null = older!.before;
    while (before !== null) {
      const raw = JSON.stringify({ before, token: older!.token });
      const res = await hono.request("/api/chat/t1/older", { method: "POST", body: raw, headers: { "content-length": String(Buffer.byteLength(raw)), origin: OWN, "sec-fetch-site": "same-origin" } });
      expect(res.status).toBe(200);
      const text = await res.text();
      bodies.push(text);
      const page = JSON.parse(text) as { items: ChatItem[]; before: number | null };
      items.unshift(...page.items);
      before = page.before;
    }
    expect(statSync(f.path).size).toBeGreaterThan(3000);
    expect(items.find((i): i is Tool => i.kind === "tool" && i.sent !== undefined)?.sent).toEqual([{ name: "shot.png", file: sentName("s1") }]);
    expect(items.find((i): i is Tool => i.kind === "tool" && i.resultPictures !== undefined)?.resultPictures).toEqual([resultName("r1")]);
    for (const b of bodies) {
      expect(b).not.toContain('"pictures"');
      expect(b).not.toContain('"paths"'); // (the call's own input, which the item always carried, still names its files)
      expect(b).not.toContain(data.source.data);
    }
  });
});
