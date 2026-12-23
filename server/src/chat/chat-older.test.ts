/*
 * chat-older.test.ts — the older sections of the earlier conversation (FR-01.86): the window arithmetic over real
 * files and the round trip (seed plus pages equal the file, without gap or repeat). The route: chat-older-route.test.ts.
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { loadHistory } from "./chat-history-load.js";
import { OVERSIZED_TEXT, historySection } from "./chat-history-page.js";
import { historyToken, rangeReaderOf } from "./chat-history-window.js";
import { asst, call, file, label, removeFiles, result, text, user } from "./chat-older-fixtures.js";

afterEach(removeFiles);

/** The seed and every older section down to the beginning, oldest first, with the cursor of each step. */
async function walk(f: { path: string; size: number }, windowBytes: number) {
  const read = rangeReaderOf({}, f.path);
  const seed = await historySection(read, { anchorEnd: f.size, end: Number.POSITIVE_INFINITY, windowBytes, now: 1 });
  let items = seed.items;
  let before = seed.before;
  const cursors: number[] = [];
  while (before !== null) {
    cursors.push(before);
    const page = await historySection(read, { anchorEnd: before, end: before, windowBytes, now: 1 });
    expect(page.before === null || page.before < before).toBe(true); // progress
    items = [...page.items, ...items];
    before = page.before;
  }
  return { items, cursors, seed };
}

describe("the seed when the file changed between the lookup and the read", () => {
  const lines = Array.from({ length: 30 }, (_, n) => user(`message ${n}`));
  const seedWith = async (sizeAtLookup: (f: ReturnType<typeof file>) => number) => {
    const f = file(lines);
    const got = await loadHistory({ now: () => 1, historyWindowBytes: 200, findSession: async () => ({ mtimeMs: 1, sizeBytes: sizeAtLookup(f), path: f.path }) }, "u");
    if (got.status !== "loaded" || !got.older) throw new Error(`not loaded: ${got.status}`);
    return { f, items: got.items, before: got.older.before };
  };

  // @covers FR-01.86
  it("a file that grew is read only for one window from its new end @FR-01.86", async () => {
    const got = await seedWith((f) => f.offsets[10]!);
    expect(got.items.map(label).at(-1)).toBe("message 29");
    expect(got.f.size - got.before).toBeLessThanOrEqual(200);
    expect(got.before).toBe(got.f.offsets[30 - got.items.length]);
  });

  // @covers FR-01.86
  it("a file that shrank gives no cursor past its end @FR-01.86", async () => {
    const got = await seedWith((f) => f.size + 10_000);
    expect(got.items.map(label).at(-1)).toBe("message 29");
    expect(got.before).toBe(got.f.offsets[30 - got.items.length]);
  });
});

describe("seed and older sections over a real file", () => {
  const lines = Array.from({ length: 60 }, (_, n) => (n % 3 === 0 ? asst([text(`reply ${n}`), text(`more ${n}`)]) : user(`message ${n} grüße 😀`)));
  const expected = lines.flatMap((_, n) => (n % 3 === 0 ? [`reply ${n}`, `more ${n}`] : [`message ${n} grüße 😀`]));

  // @covers FR-01.86
  it.each([["LF", "\n"], ["CRLF", "\r\n"]])("cover every line once, in order, with unique ids that name the line's byte offset (%s, non-ASCII at the cuts)", async (_n, eol) => {
    const f = file(lines, eol);
    for (const windowBytes of [200, 257, 1000, 4096, f.size, f.size + 100]) {
      const got = await walk(f, windowBytes);
      expect(got.items.map(label)).toEqual(expected);
      expect(new Set(got.items.map((i) => i.id)).size).toBe(got.items.length);
      expect(got.items.every((i) => f.offsets.includes(Number(i.id.split("-")[1])))).toBe(true);
    }
  });

  // @covers FR-01.86
  it("a window that starts on a line start keeps that line", async () => {
    const f = file([user("one"), user("two"), user("three")]);
    const got = await historySection(rangeReaderOf({}, f.path), { anchorEnd: f.size, end: f.size, windowBytes: f.size - f.offsets[1]!, now: 1 });
    expect(got.items.map(label)).toEqual(["two", "three"]);
    expect(got.before).toBe(f.offsets[1]);
    const oneByteMore = await historySection(rangeReaderOf({}, f.path), { anchorEnd: f.size, end: f.size, windowBytes: f.size - f.offsets[1]! - 1, now: 1 });
    expect(oneByteMore.items.map(label)).toEqual(["three"]);
  });

  // @covers FR-01.86
  it("a whole file in one window has nothing older", async () => {
    const f = file([user("one")]);
    expect((await walk(f, 10_000)).seed.before).toBeNull();
  });

  // @covers FR-01.86
  it.each([
    ["at the start", [user("x".repeat(900)), user("a"), user("b")], [OVERSIZED_TEXT, "a", "b"]],
    ["in the middle", [user("a"), user("x".repeat(900)), user("b")], ["a", OVERSIZED_TEXT, "b"]],
    ["at the end", [user("a"), user("b"), user("x".repeat(900))], ["a", "b", OVERSIZED_TEXT]],
  ])("a line longer than the window %s becomes one notice and the walk goes on", async (_n, source, want) => {
    const got = await walk(file(source), 200);
    expect(got.items.map(label)).toEqual(want);
  });

  // @covers FR-01.86
  it("a huge last line that is still being written is stood in for too", async () => {
    const f = file([user("a")]);
    writeFileSync(f.path, `${readFileSync(f.path, "utf8")}{"type":"user","x":"${"y".repeat(900)}`);
    const size = statSync(f.path).size;
    expect((await walk({ path: f.path, size }, 200)).items.map(label)).toEqual(["a", OVERSIZED_TEXT]);
  });

  // @covers FR-01.86
  it("lines with several items are cut as a whole at the item limit and nothing is lost", async () => {
    const source = Array.from({ length: 180 }, (_, n) => asst([text(`a${n}`), text(`b${n}`), text(`c${n}`)]));
    const got = await walk(file(source), 10_000_000);
    expect(got.seed.items.length).toBe(399); // 400 would split line 46
    expect(got.items.map(label)).toEqual(source.flatMap((_, n) => [`a${n}`, `b${n}`, `c${n}`]));
  });

  // @covers FR-01.86
  it("a call split from its result is finished without it, and the result alone is dropped", async () => {
    const f = file([user("go"), call("c1"), result("c1", "z".repeat(40)), user("later")]);
    const cut = f.offsets[2]!;
    const older = await historySection(rangeReaderOf({}, f.path), { anchorEnd: cut, end: cut, windowBytes: 10_000, now: 1 });
    expect(older.items.at(-1)).toMatchObject({ kind: "tool", status: "done", resultMissing: true });
    const newer = await historySection(rangeReaderOf({}, f.path), { anchorEnd: f.size, end: Number.POSITIVE_INFINITY, windowBytes: f.size - cut, now: 1 });
    expect(newer.items.map(label)).toEqual(["later"]);
  });

  // @covers FR-01.86
  it.each([
    ["at the end of the file", [] as string[]],
    ["with messages after it", [user("after")]],
  ])("a call whose oversized result was skipped is finished without it, never failed, %s @FR-01.86", async (_n, tail) => {
    const f = file([user("go"), call("c1"), result("c1", "z".repeat(900)), ...tail]);
    for (const windowBytes of [200, 300]) {
      const got = await walk(f, windowBytes);
      expect(got.items.find((i) => i.kind === "tool")).toMatchObject({ status: "done", resultMissing: true });
      expect(got.items.map(label)).toEqual(["go", "tool:Bash", OVERSIZED_TEXT, ...(tail.length ? ["after"] : [])]);
    }
  });

  // @covers FR-01.86
  it("the token stays while the file grows and changes with another first line", async () => {
    const f = file([user("first"), user("second")]);
    const before = await historyToken(rangeReaderOf({}, f.path));
    writeFileSync(f.path, `${readFileSync(f.path, "utf8")}${user("third")}\n`);
    expect(await historyToken(rangeReaderOf({}, f.path))).toBe(before);
    writeFileSync(f.path, `${user("other")}\n`);
    expect(await historyToken(rangeReaderOf({}, f.path))).not.toBe(before);
  });
});
