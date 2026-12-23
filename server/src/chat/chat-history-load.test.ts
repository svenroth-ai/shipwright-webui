/*
 * chat-history-load.test.ts — reading the tail of the session file for the earlier conversation (FR-01.86, AC-5, AC-6, E-3, E-11).
 */
import { describe, expect, it, vi } from "vitest";

import type { TailRead } from "../core/session-jsonl-io.js";
import { HISTORY_FAILED_TEXT, HISTORY_TAIL_BYTES, loadHistory } from "./chat-history-load.js";
import { readWindow } from "./chat-history-window.js";

const line = (o: unknown): string => `${JSON.stringify(o)}\n`;
const userLine = (t: string) => line({ type: "user", message: { content: t } });
const tail = (s: string | Buffer): TailRead => { const bytes = Buffer.isBuffer(s) ? s : Buffer.from(s, "utf8"); return { bytes, size: bytes.length }; };
const now = () => 1_000;
const loadItems = async (...a: Parameters<typeof loadHistory>) => (await loadHistory(...a)).items;
const found = (sizeBytes: number) => async () => ({ mtimeMs: 1, sizeBytes, path: "/x/s.jsonl" });

describe("loading the earlier conversation", () => {
  // @covers FR-01.86
  it("reads the whole file when it is small and maps it", async () => {
    const body = userLine("one") + userLine("two");
    const readTail = vi.fn(async () => tail(body));
    const items = await loadItems({ now, findSession: found(body.length), readTail }, "uuid");
    expect(readTail).toHaveBeenCalledWith("/x/s.jsonl", 0);
    expect(items.map((i) => (i.kind === "user" ? i.text : i.kind))).toEqual(["one", "two"]);
  });

  // @covers FR-01.86
  it("reads only the tail of a big file, drops the first partial line and says where the older conversation ends (E-3)", async () => {
    const size = HISTORY_TAIL_BYTES + 5000;
    const readTail = vi.fn(async () => tail(`rtial","x":1}}\n${userLine("kept")}`));
    const got = await loadHistory({ now, findSession: found(size), readTail }, "uuid");
    const items = got.items;
    expect(got).toMatchObject({ older: { before: size - HISTORY_TAIL_BYTES - 1 + 'rtial","x":1}}\n'.length } });
    expect(readTail).toHaveBeenCalledWith("/x/s.jsonl", size - HISTORY_TAIL_BYTES - 1); // one byte more: does a line begin at the window?
    expect(items.map((i) => (i.kind === "user" ? i.text : i.kind))).toEqual(["kept"]);
  });

  // @covers FR-01.86
  it("tells loaded, absent and failed apart", async () => {
    const body = userLine("one");
    expect((await loadHistory({ now, findSession: found(body.length), readTail: async () => tail(body) }, "u")).status).toBe("loaded");
    expect((await loadHistory({ now, findSession: found(0), readTail: async () => tail("") }, "u"))).toMatchObject({ status: "loaded", items: [] }); // a file with nothing to show is loaded, not absent
    expect((await loadHistory({ now, findSession: async () => null }, "u")).status).toBe("absent");
    expect((await loadHistory({ now, findSession: found(1), readTail: async () => { throw Object.assign(new Error("x"), { code: "ENOENT" }); } }, "u")).status).toBe("absent");
    expect((await loadHistory({ now, findSession: found(1), readTail: async () => { throw new Error("x"); } }, "u")).status).toBe("failed");
    expect((await loadHistory({ now, findSession: found(1), readTail: () => new Promise<TailRead>(() => undefined) }, "u", 10)).status).toBe("failed");
  });

  // @covers FR-01.86
  it("yields nothing, without a notice, when there is no session file", async () => {
    expect(await loadItems({ now, findSession: async () => null, readTail: vi.fn() }, "uuid")).toEqual([]);
    const gone = Object.assign(new Error("gone"), { code: "ENOENT" });
    expect(await loadItems({ now, findSession: found(10), readTail: async () => { throw gone; } }, "uuid")).toEqual([]);
  });

  // @covers FR-01.86
  it("opens with what could be read when a line cannot be understood (AC-5)", async () => {
    const items = await loadItems({ now, findSession: found(50), readTail: async () => tail(`${userLine("ok")}not json at all\n{"type":"user","mess`) }, "uuid");
    expect(items).toHaveLength(1);
  });

  // @covers FR-01.86
  it("yields one warning notice when the read fails (E-11)", async () => {
    const items = await loadItems({ now, findSession: found(10), readTail: async () => { throw Object.assign(new Error("denied"), { code: "EISDIR" }); } }, "uuid");
    expect(items).toMatchObject([{ kind: "notice", level: "warn", text: HISTORY_FAILED_TEXT }]);
    const lookup = await loadItems({ now, findSession: async () => { throw new Error("walk failed"); } }, "uuid");
    expect(lookup).toMatchObject([{ kind: "notice", level: "warn" }]);
  });

  // @covers FR-01.86
  it("a read that finishes after the limit changes nothing: the warning stays the only result", async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const readTail = async (): Promise<TailRead> => { await gate; return tail(userLine("too late")); };
    const items = await loadItems({ now, findSession: found(10), readTail, historyTimeoutMs: 20 }, "uuid");
    open();
    await new Promise((r) => setTimeout(r, 20));
    expect(items).toMatchObject([{ kind: "notice", level: "warn", text: HISTORY_FAILED_TEXT }]);
  });

  // @covers FR-01.86
  it("does not wait longer than the limit: a warning notice, no hang (E-11)", async () => {
    const items = await loadItems({ now, findSession: found(10), readTail: () => new Promise<TailRead>(() => undefined), historyTimeoutMs: 20 }, "uuid");
    expect(items).toMatchObject([{ kind: "notice", level: "warn", text: HISTORY_FAILED_TEXT }]);
  });
});

describe("a session file written a moment ago", () => {
  const at = 1_000_000;
  const body = userLine("still going");
  const file = { mtimeMs: at - 5_000, sizeBytes: body.length, path: "/x/s.jsonl" };
  const deps = { now: () => at, findSession: async () => file, readTail: async () => tail(body) };

  // @covers FR-01.86
  it("is not called interrupted while another Claude may be writing it", async () => {
    expect(await loadHistory(deps, "u")).toMatchObject({ status: "loaded", interrupted: false });
    const other = async () => ({ mtimeMs: file.mtimeMs - 1, sizeBytes: file.sizeBytes });
    expect(await loadHistory(deps, "u", 1000, other)).toMatchObject({ interrupted: false });
  });

  // @covers FR-01.86
  it("is called interrupted when this server's own stopped child left it that way", async () => {
    const own = async () => ({ mtimeMs: file.mtimeMs, sizeBytes: file.sizeBytes });
    expect(await loadHistory(deps, "u", 1000, own)).toMatchObject({ status: "loaded", interrupted: true });
  });
});

describe("a session a live process holds", () => {
  const at = 1_000_000;
  const open = line({ type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "Bash", input: {} }] } });
  const body = userLine("a long step") + open;
  const readTail = async () => tail(body);
  const older = { mtimeMs: at - 60_000, sizeBytes: body.length, path: "/x/s.jsonl" };
  const deps = { now: () => at, findSession: async () => older, readTail };

  // @covers FR-01.86
  it("is not called interrupted, however long the file has been quiet", async () => {
    const got = await loadHistory(deps, "u", 1000, undefined, async () => true);
    expect(got).toMatchObject({ status: "loaded", interrupted: false });
    expect(got).toHaveProperty("recheck"); // looked at again
  });

  // @covers FR-01.86
  it("is called interrupted when nothing holds it", async () => {
    expect(await loadHistory(deps, "u", 1000, undefined, async () => false)).toMatchObject({ interrupted: true });
  });

  // @covers FR-01.86
  it("is looked at again when it is held and also just written", async () => {
    const got = await loadHistory({ ...deps, findSession: async () => ({ ...older, mtimeMs: at - 5_000 }) }, "u", 1000, undefined, async () => true);
    expect(got).toMatchObject({ interrupted: false });
    expect(got).toHaveProperty("recheck"); // looked at again
  });
});

describe("a holder probe that does not answer", () => {
  // @covers FR-01.86
  it("counts as held and does not cost the conversation that was read", async () => {
    const body = userLine("cut here");
    const got = await loadHistory({ now: () => 10_000_000, findSession: found(body.length), readTail: async () => tail(body) }, "u", 200, undefined, () => new Promise<boolean>(() => undefined));
    expect(got).toMatchObject({ status: "loaded", interrupted: false });
    expect(got.items).toHaveLength(1);
    expect(got).toHaveProperty("recheck");
  });
});

describe("a file that changes while the holder is asked", () => {
  // @covers FR-01.86
  it("is not called interrupted from the older read: it is looked at again", async () => {
    const body = userLine("cut here");
    for (const change of [{ sizeBytes: body.length + 10 }, { mtimeMs: 2 }]) {
      const file = { mtimeMs: 1, sizeBytes: body.length, path: "/x/s.jsonl" };
      const got = await loadHistory({ now: () => 10_000_000, findSession: async () => ({ ...file }), readTail: async () => tail(body) }, "u", 200, undefined, async () => { Object.assign(file, change); return false; });
      expect(got).toMatchObject({ status: "loaded", interrupted: false });
      expect(got).toHaveProperty("recheck");
    }
  });
});

describe("the tail of the file", () => {
  // @covers FR-01.86
  it("drops the first partial line only when the read began inside the file", async () => {
    const whole = Buffer.from(userLine("a") + userLine("b"));
    const read = async (from: number, end: number): Promise<TailRead> => ({ bytes: whole.subarray(from, end), size: whole.length });
    expect((await readWindow(read, whole.length, whole.length, whole.length)).lines).toHaveLength(2);
    const cut = await readWindow(read, whole.length, whole.length, whole.length - 7);
    expect(cut.lines).toHaveLength(1);
    expect(cut.start).toBe(userLine("a").length);
  });
});
