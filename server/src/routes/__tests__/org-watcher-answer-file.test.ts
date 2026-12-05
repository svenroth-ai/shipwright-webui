/*
 * org-watcher-answer-file.test.ts — the kept full text of a watcher's answer is shown only when it equals what Leadwright
 * recorded (wake-session WU 5, FR-01.79). Temp folders only.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readKeptAnswer } from "../org-watcher-answer-file.js";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "wu5-kept-"));
  mkdirSync(path.join(root, "writer", "watcher-answers"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const keep = (id: string, body: unknown) => writeFileSync(path.join(root, "writer", "watcher-answers", `${id}.json`), typeof body === "string" ? body : JSON.stringify(body));
const text = "A long answer ".repeat(60);

describe("readKeptAnswer", () => {
  // @covers FR-01.79
  it("returns the text only when its sha256 and its length equal the item's", () => {
    keep("i1", { taskId: "t", turnRef: "a", answer: text });
    expect(readKeptAnswer(root, "writer", "i1", { answerLength: text.length, answerSha256: sha(text) })).toBe(text);
    expect(readKeptAnswer(root, "writer", "i1", { answerLength: undefined, answerSha256: sha(text) })).toBe(text);
    expect(readKeptAnswer(root, "writer", "i1", { answerLength: text.length + 1, answerSha256: sha(text) })).toBeNull();
    expect(readKeptAnswer(root, "writer", "i1", { answerLength: text.length, answerSha256: sha("other") })).toBeNull();
    expect(readKeptAnswer(root, "writer", "i1", { answerLength: text.length, answerSha256: undefined })).toBeNull();
  });

  // @covers FR-01.79
  it("reads null for a missing, torn, oversize or malformed file", () => {
    const exp = { answerLength: 3, answerSha256: sha("abc") };
    expect(readKeptAnswer(root, "writer", "none", exp)).toBeNull();
    keep("torn", '{"answer":"ab');
    expect(readKeptAnswer(root, "writer", "torn", exp)).toBeNull();
    keep("nul", "null");
    expect(readKeptAnswer(root, "writer", "nul", exp)).toBeNull();
    keep("num", { answer: 5 });
    expect(readKeptAnswer(root, "writer", "num", exp)).toBeNull();
    keep("big", { answer: "x".repeat(70 * 1024) });
    expect(readKeptAnswer(root, "writer", "big", exp)).toBeNull();
  });

  // @covers FR-01.79
  it("builds the path only from ids that match Leadwright's own patterns", () => {
    const exp = { answerLength: 3, answerSha256: sha("abc") };
    for (const [a, i] of [["../writer", "i1"], ["writer", "../x"], ["you", "i1"], ["", "i1"], ["writer", ""], ["writer", "a/b"]]) expect(readKeptAnswer(root, a, i, exp)).toBeNull();
  });
});
