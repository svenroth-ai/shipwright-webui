/*
 * chat-frames-record.test.ts — the boundary between the server's frames and the client's reducer
 * (FR-01.86, touches_io_boundary). A scripted conversation runs through the real manager and the
 * stand-in CLI (fixtures/fake-claude.mjs); every frame a socket would get is recorded, ids are
 * normalised, and the result must equal the fixture the client reducer test replays:
 *   client/src/components/chat/__fixtures__/chat-frames.json
 * Rewrite the fixture with  UPDATE_CHAT_FRAMES=1  after a deliberate frame change.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { ChatManager } from "./chat-manager.js";
import { realSpawn } from "./chat-process.js";
import { harness, sendAs } from "./chat-test-deps.js";
import type { ChatItem, ChatServerFrame } from "./chat-types.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, "fixtures", "fake-claude.mjs");
const FIXTURE = path.resolve(HERE, "..", "..", "..", "client", "src", "components", "chat", "__fixtures__", "chat-frames.json");

/** Replay the item_added / item_updated frames of a recording: the text each streamed item ends with. */
function deltaTexts(frames: ChatServerFrame[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of frames) {
    if (f.type === "item_added" && (f.item.kind === "assistant_text" || f.item.kind === "thinking")) out.set(f.item.id, f.item.text);
    else if (f.type === "item_updated") {
      const append = (f as { appendText?: unknown }).appendText;
      if (typeof append === "string" && out.has(f.id)) out.set(f.id, `${out.get(f.id)}${append}`);
    }
  }
  return out;
}

const wait = async (cond: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timeout waiting for the stand-in");
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** Random ids (uuids) become u-1, n-1 ... in order of first appearance, so the recording is stable. */
function normalise(frames: ChatServerFrame[]): ChatServerFrame[] {
  const map = new Map<string, string>();
  const counters: Record<string, number> = {};
  const norm = (id: string): string => {
    if (!/^[a-z]+-[0-9a-f]{8}-/.test(id)) return id;
    const hit = map.get(id);
    if (hit) return hit;
    const prefix = id.slice(0, id.indexOf("-"));
    counters[prefix] = (counters[prefix] ?? 0) + 1;
    const next = `${prefix}-${counters[prefix]}`;
    map.set(id, next);
    return next;
  };
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => {
        if (k === "id" && typeof x === "string") return [k, norm(x)];
        if (k === "ts" || k === "durationMs" || k === "sessionId") return [k, 0];
        return [k, walk(x)];
      }));
    }
    return v;
  };
  return walk(frames) as ChatServerFrame[];
}

describe("recorded frames of a scripted conversation", () => {
  it("equal the fixture the client reducer replays", async () => { // @covers FR-01.86
    const h = harness();
    h.state.cli = { ok: true, file: process.execPath, prefix: [FAKE], version: null };
    const deps = { ...h.deps, spawn: realSpawn, env: () => ({ ...process.env }) };
    const mgr = new ChatManager(deps);
    const frames: ChatServerFrame[] = [];
    const detach = mgr.attach("t1", (f) => frames.push(f));
    const items = (): ChatItem[] => mgr.sessionOf("t1")?.items ?? [];
    const turns = (): number => frames.filter((f) => f.type === "turn_end").length;
    const pending = (kind: string): ChatItem | undefined => items().find((i) => i.kind === kind && "state" in i && i.state === "pending");
    try {
      await sendAs(mgr, "t1", { type: "send", text: "hello" });
      await wait(() => turns() === 1);
      await sendAs(mgr, "t1", { type: "send", text: "write" });
      await wait(() => pending("permission") !== undefined);
      await sendAs(mgr, "t1", { type: "permission", id: pending("permission")!.id, decision: "allow" });
      await wait(() => turns() === 2);
      await sendAs(mgr, "t1", { type: "send", text: "ask" });
      await wait(() => pending("question") !== undefined);
      await sendAs(mgr, "t1", { type: "answer", id: pending("question")!.id, answers: { "Which colour?": "Green" } });
      await wait(() => turns() === 3);
      await sendAs(mgr, "t1", { type: "send", text: "plan" });
      await wait(() => pending("plan") !== undefined);
      await sendAs(mgr, "t1", { type: "plan", id: pending("plan")!.id, decision: "approve" });
      await wait(() => turns() === 4);
      await sendAs(mgr, "t1", { type: "send", text: "/compact" });
      await wait(() => turns() === 5);
      const last = mgr.sessionOf("t1")!.snapshot();
      const recording = { frames: normalise([...frames, last]) };
      if (process.env.UPDATE_CHAT_FRAMES === "1" || !existsSync(FIXTURE)) {
        mkdirSync(path.dirname(FIXTURE), { recursive: true });
        writeFileSync(FIXTURE, `${JSON.stringify(recording, null, 1)}\n`, "utf8");
      }
      const stored = JSON.parse(readFileSync(FIXTURE, "utf8")) as { frames: ChatServerFrame[] };
      // Streaming chunk boundaries and counters of the stand-in may vary in how text is split; compare the shape that matters.
      const shape = (fs: ChatServerFrame[]) => fs.map((f) => f.type + (f.type === "item_added" ? `:${f.item.kind}` : ""));
      expect(shape(recording.frames).filter((s) => s !== "item_updated")).toEqual(shape(stored.frames).filter((s) => s !== "item_updated"));
      expect((recording.frames.at(-1) as { items: ChatItem[] }).items).toEqual((stored.frames.at(-1) as { items: ChatItem[] }).items);
      // The delta encoding: per streamed item, what was added plus every appendText equals the text the final snapshot holds,
      // in the live recording AND in the stored fixture (a changed delta encoding fails here, not only in the client).
      for (const frames of [recording.frames, stored.frames]) {
        const built = deltaTexts(frames);
        const finalItems = (frames.at(-1) as { items: ChatItem[] }).items;
        const streamed = finalItems.filter((i) => i.kind === "assistant_text" || i.kind === "thinking");
        expect(streamed.length).toBeGreaterThan(0);
        for (const item of streamed) expect(built.get(item.id), `item ${item.id}`).toBe((item as { text: string }).text);
        expect(frames.some((f) => f.type === "item_updated" && typeof (f as { appendText?: unknown }).appendText === "string")).toBe(true);
      }
    } finally {
      detach();
      mgr.killAll();
    }
  }, 30_000);
});
