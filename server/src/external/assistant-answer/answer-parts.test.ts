/*
 * answer-parts.test.ts — the answer route's pure parts (assistant-sessions
 * WU 11): the bytes, the transcript turn, the screen, the brakes.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ANSWER_AUDIT_FILE, brakeHit, fileAnswerAudit, type SentRecord } from "./answer-audit.js";
import { optionOnScreen, readScreen } from "./answer-screen.js";
import { menuAnswerBytes, originPrefix, sanitiseAnswer, textAnswerBytes } from "./answer-text.js";
import { MENU_SCREEN, PERMISSION_SCREEN, PROMPT_SCREEN, TRUST_SCREEN, askEntry, assistantText, toolResult, userEntry } from "./answer-route.test-fixtures.js";
import { questionAnswered, readTurn, turnMatches } from "./transcript-turn.js";

describe("answer bytes", () => {
  // @covers FR-01.10
  it("strips ESC, Ctrl-C, every other control byte and C1 (one-byte CSI); keeps newlines and tabs", () => {
    expect(sanitiseAnswer("a\x1bb\x03c\x00d\x7fe\x9bf\tg\r\nh\ri")).toBe("abcdef\tg\nh\ni");
  });

  // @covers FR-01.10
  it("a name cannot smuggle a line break or an escape into the prefix", () => {
    expect(originPrefix("Plan\x1b[2J\r\nner")).toBe("(from Plan[2J ner) ");
  });

  // @covers FR-01.10
  it("text: bracketed paste and one carriage return; the hash covers prefix and text only", () => {
    const b = textAnswerBytes("Watcher", "ok");
    expect(b.bytes).toBe("\x1b[200~(from Watcher) ok\x1b[201~\r");
    expect(b.payload).toBe("(from Watcher) ok");
  });

  // @covers FR-01.10
  it("menu: exactly one raw digit, no paste, no carriage return; only 1-9", () => {
    expect(menuAnswerBytes(3).bytes).toBe("3");
    expect(() => menuAnswerBytes(10)).toThrow();
    expect(() => menuAnswerBytes(0)).toThrow();
  });
});

describe("transcript turn", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "wu11-turn-"));
    file = path.join(dir, "s.jsonl");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const write = (lines: unknown[], tail = "") => writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join("") + tail);

  // @covers FR-01.10
  it("the turn is the last user or assistant entry; notes, snapshots and sidechains never move it", () => {
    write([userEntry("u-1"), assistantText("a-1"), { type: "system", uuid: "s-1", subtype: "turn_duration" }, { type: "file-history-snapshot", messageId: "x" }, { ...userEntry("side"), isSidechain: true }]);
    const turn = readTurn(file);
    expect(turn).toEqual({ ok: true, lastRef: "a-1", lastType: "assistant", pending: null, toolPending: false });
  });

  // @covers FR-01.10
  it("a pending AskUserQuestion is read with its options; its tool_use id also matches", () => {
    write([userEntry("u-1"), askEntry("a-2", "toolu_9")]);
    const turn = readTurn(file);
    if (!turn.ok) throw new Error("expected a turn");
    expect(turn.pending).toEqual({ toolUseId: "toolu_9", questions: [{ question: "Pick a color", multiSelect: false, options: ["Red", "Green", "Blue"] }] });
    expect(turnMatches(turn, "toolu_9")).toBe(true);
    expect(turnMatches(turn, "a-2")).toBe(true);
    expect(turnMatches(turn, "u-1")).toBe(false);
  });

  // @covers FR-01.10
  it("a last line still being written, an empty file or a missing one is not a turn", () => {
    write([userEntry("u-1")], '{"type":"assistant","uuid":"a-');
    expect(readTurn(file)).toEqual({ ok: false, reason: "partial_line" });
    writeFileSync(file, "");
    expect(readTurn(file)).toEqual({ ok: false, reason: "empty" });
    expect(readTurn(path.join(dir, "missing.jsonl"))).toEqual({ ok: false, reason: "unreadable" });
  });

  // @covers FR-01.10
  it("an entry bigger than the first tail window is still found (the window grows)", () => {
    write([userEntry("u-1"), assistantText("a-big", "x".repeat(200_000))]);
    expect(readTurn(file)).toMatchObject({ ok: true, lastRef: "a-big" });
  });

  // @covers FR-01.10
  it("the question's answer is seen only as a tool_result for its own id", () => {
    write([askEntry("a-2", "toolu_9"), toolResult("u-3", "toolu_other")]);
    expect(questionAnswered(file, "toolu_9")).toBe(false);
    write([askEntry("a-2", "toolu_9"), toolResult("u-3", "toolu_9")]);
    expect(questionAnswered(file, "toolu_9")).toBe(true);
  });
});

describe("screen", () => {
  // @covers FR-01.10
  it("tells the prompt, a menu, a permission prompt, the trust dialog and no mirror apart", () => {
    expect(readScreen(PROMPT_SCREEN)).toEqual({ kind: "prompt", inputEmpty: true });
    expect(readScreen(MENU_SCREEN)).toMatchObject({ kind: "menu" });
    expect(readScreen(PERMISSION_SCREEN)).toEqual({ kind: "permission_prompt" });
    expect(readScreen(TRUST_SCREEN)).toEqual({ kind: "trust_dialog" });
    expect(readScreen(null)).toEqual({ kind: "unavailable" });
    expect(readScreen("  \n ")).toEqual({ kind: "unavailable" });
  });

  // @covers FR-01.10
  it("an assistant's own question in its text is a prompt, not a permission prompt", () => {
    expect(readScreen(`Do you want to proceed with the plan?\n${PROMPT_SCREEN}`)).toEqual({ kind: "prompt", inputEmpty: true });
  });

  // @covers FR-01.10
  it("finds 'n. label' in the picker", () => {
    const s = readScreen(MENU_SCREEN);
    if (s.kind !== "menu" || s.block === null) throw new Error("expected a picker");
    expect(optionOnScreen(s.block, 2, "Green", "Pick a color")).toBe(true);
    expect(optionOnScreen(s.block, 3, "Green", "Pick a color")).toBe(false);
    expect(optionOnScreen(s.block, 2, "", "Pick a color")).toBe(false);
    expect(optionOnScreen(s.block, 2, "Gree", "Pick a color")).toBe(false); // a shorter label never matches a longer rendered one
    expect(optionOnScreen(s.block, 2, "Green", "Pick a size")).toBe(false); // another question's picker
    expect(optionOnScreen(s.block, 2, "Green", "")).toBe(false);
  });

  // @covers FR-01.10
  it("matches labels literally (regex characters, row start, a long label cut after 24 characters)", () => {
    const block = "Which one?\n❯ 1. a+b (x)\n  2. .*\n  12. Blue\n  3. A very long option label that the picker cuts…";
    expect(optionOnScreen(block, 1, "a+b (x)", "Which one?")).toBe(true);
    expect(optionOnScreen(block, 2, ".*", "Which one?")).toBe(true);
    expect(optionOnScreen(block, 1, "a+", "Which one?")).toBe(false); // the shown label goes on
    expect(optionOnScreen(block, 2, "Blue", "Which one?")).toBe(false); // "12." is not row 2
    expect(optionOnScreen(block, 3, "A very long option label that the picker cuts off", "Which one?")).toBe(true);
    expect(optionOnScreen(block, 3, "A very long option title that differs early", "Which one?")).toBe(false);
  });
});

describe("brakes", () => {
  const sent = (turnRef: string, at: string, taskId = "t"): SentRecord => ({ v: 1, event: "sent", at, taskId, sessionUuid: "s", assistant: "w", turnRef, kind: "text", writtenHash: "h" });
  const now = Date.parse("2026-12-02T12:00:00Z");

  // @covers FR-01.10
  it("one per turnRef across tasks; three per task per rolling hour; a damaged time counts as recent", () => {
    expect(brakeHit([sent("r", "2026-12-01T00:00:00Z", "other")], "t", ["r"], now)).toBe("already_answered");
    const three = [sent("a", "2026-12-02T11:10:00Z"), sent("b", "2026-12-02T11:20:00Z"), sent("c", "2026-12-02T11:30:00Z")];
    expect(brakeHit(three, "t", ["d"], now)).toBe("session_hourly_limit");
    expect(brakeHit(three, "other-task", ["d"], now)).toBeNull();
    expect(brakeHit([sent("a", "2026-12-02T10:59:59Z"), ...three.slice(1)], "t", ["d"], now)).toBeNull();
    expect(brakeHit([sent("a", "garbage"), ...three.slice(1)], "t", ["d"], now)).toBe("session_hourly_limit");
  });

  // @covers FR-01.10
  it("a torn last audit line never hides the next sent record from the brakes", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "answer-audit-"));
    try {
      writeFileSync(path.join(dir, ANSWER_AUDIT_FILE), `${JSON.stringify(sent("a", "2026-12-02T11:10:00Z"))}\n{"v":1,"event":"sent","at":"2026-12-02T11:1`);
      const audit = fileAnswerAudit(dir);
      audit.append(sent("b", "2026-12-02T11:20:00Z"));
      const records = audit.read();
      expect(records.map((r) => r.turnRef)).toEqual(["a", "b"]);
      expect(brakeHit(records, "t", ["b"], now)).toBe("already_answered");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
