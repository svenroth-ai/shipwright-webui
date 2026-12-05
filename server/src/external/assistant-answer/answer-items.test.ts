/*
 * answer-items.test.ts — the durable once-only record of used answer items (wake-session WU 5, FR-01.79) and the pure
 * item check. Real files in temp folders only.
 */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { itemRefusal, sha256Hex } from "./answer-item-check.js";
import { ANSWER_ITEMS_FILE, fileAnswerItems, type StoredResult } from "./answer-items.js";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "wu5-store-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const target = { taskId: "t1", assistant: "w", turnRef: "a-1" };
const result: StoredResult = { ...target, kind: "text", option: null, writtenHash: "h", landed: null, at: "2026-12-05T10:00:00Z" };
const AT = "2026-12-05T10:00:00Z";

describe("the answer item store", () => {
  // @covers FR-01.79
  it("an unused id is null; writing, written and released follow the last line", () => {
    const s = fileAnswerItems(tmp());
    expect(s.get("i1")).toBeNull();
    s.markWriting("i1", target, AT);
    expect(s.get("i1")).toMatchObject({ state: "writing", ...target });
    s.release("i1", AT);
    expect(s.get("i1")).toBeNull();
    s.markWriting("i1", target, AT);
    s.markWritten("i1", result);
    expect(s.get("i1")).toMatchObject({ state: "written", result });
    s.markWritten("i1", { ...result, landed: true });
    expect((s.get("i1") as { result: StoredResult }).result.landed).toBe(true);
    expect(s.get("other")).toBeNull();
  });

  // @covers FR-01.79
  it("survives a restart: a new store over the same folder reads the same state", () => {
    const dir = tmp();
    fileAnswerItems(dir).markWriting("i1", target, AT);
    expect(fileAnswerItems(dir).get("i1")).toMatchObject({ state: "writing" });
  });

  // @covers FR-01.79
  it("skips an unreadable line and a torn last line does not shut the store", () => {
    const dir = tmp();
    const s = fileAnswerItems(dir);
    s.markWriting("i1", target, AT);
    appendFileSync(path.join(dir, ANSWER_ITEMS_FILE), '{"v":1,"event":"writ');
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(s.get("i1")).toMatchObject({ state: "writing" });
    s.markWritten("i1", result);
    expect(s.get("i1")).toMatchObject({ state: "written" });
  });

  // @covers FR-01.79
  it("a file that cannot be read throws instead of reading as unused", () => {
    const dir = tmp();
    // A directory where the file should be: reading it is EISDIR, not ENOENT.
    const s = fileAnswerItems(path.join(dir, "x"));
    s.markWriting("i1", target, AT);
    rmSync(path.join(dir, "x", ANSWER_ITEMS_FILE));
    mkdirSync(path.join(dir, "x", ANSWER_ITEMS_FILE));
    expect(() => s.get("i1")).toThrow();
    expect(() => s.markWriting("i2", target, AT)).toThrow();
  });

  // @covers FR-01.79
  it("prune drops the lines of ids that are no longer needed", () => {
    const dir = tmp();
    const s = fileAnswerItems(dir);
    s.markWriting("i1", target, AT);
    s.markWritten("i1", result);
    s.markWriting("i2", target, AT);
    s.prune((id) => id === "i2");
    expect(s.get("i1")).toBeNull();
    expect(s.get("i2")).toMatchObject({ state: "writing" });
    expect(readFileSync(path.join(dir, ANSWER_ITEMS_FILE), "utf8").trim().split("\n")).toHaveLength(1);
  });
});

describe("itemRefusal", () => {
  const answer = "Yes.";
  const t = { assistant: "w", taskId: "t1", turnRef: "a-1", answer };
  const item = (over: Record<string, unknown> = {}) =>
    ({ rev: 1, kind: "watcher_answer", assistant: "w", ref: "a-1", sessionTaskId: "t1", at: AT, state: "approved", decidedBy: "you", answerSha256: sha256Hex(answer), answerLength: answer.length, ...over }) as never;

  // @covers FR-01.79
  it("passes the operator's approval, in the Inbox or in the session, approved or executing", () => {
    for (const over of [{}, { state: "executing" }, { decidedBy: "operator-turn:t-3" }]) expect(itemRefusal(item(over), t)).toBeNull();
    expect(itemRefusal(item({ answerLength: undefined }), t)).toBeNull(); // an older Leadwright records no length
  });

  // @covers FR-01.79
  it("refuses everything else, fail closed", () => {
    expect(itemRefusal(undefined, t)).toBe("item_not_approved");
    expect(itemRefusal(item({ decidedBy: "writer" }), t)).toBe("item_not_approved");
    expect(itemRefusal(item({ decidedBy: undefined }), t)).toBe("item_not_approved");
    expect(itemRefusal(item({ state: "open" }), t)).toBe("item_not_approved");
    // Leadwright 4e1c4b3 ends an item in done or failed; the daemon never posts a finished item again (WU 9 re-vendor).
    expect(itemRefusal(item({ state: "done" }), t)).toBe("item_not_approved");
    expect(itemRefusal(item({ state: "failed" }), t)).toBe("item_not_approved");
    expect(itemRefusal(item({ notice: true }), t)).toBe("item_not_approved");
    expect(itemRefusal(item({ sessionTaskId: "t2" }), t)).toBe("item_mismatch");
    expect(itemRefusal(item({ ref: "a-2" }), t)).toBe("item_mismatch");
    expect(itemRefusal(item({ answerSha256: undefined }), t)).toBe("item_text_mismatch");
    expect(itemRefusal(item({ answerLength: 99 }), t)).toBe("item_text_mismatch");
    expect(itemRefusal(item(), { ...t, answer: "No." })).toBe("item_text_mismatch");
  });
});
