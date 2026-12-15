/*
 * answer-route.carryover.test.ts — the three WU 11 3f-bis medium findings, fixed in WU 12 because Approve (inbox)
 * -> Leadwright watcher -> this route now runs end to end: a trailing backslash, a chunked write that fails, and
 * an input box that is not anchored. Every refusal leaves the pty untouched; no real terminal is started.
 */
import { afterEach, describe, expect, it } from "vitest";

import { sanitiseAnswer, textAnswerBytes } from "./answer-text.js";
import { readScreen } from "./answer-screen.js";
import { PROMPT_SCREEN, WATCHER, answerHarness, type AnswerHarness, type HarnessOptions } from "./answer-route.test-fixtures.js";

let h: AnswerHarness;
const make = (o: HarnessOptions = {}) => (h = answerHarness(o));
afterEach(() => h?.cleanup());
const post = (answer: string) => h.post({ assistant: WATCHER, turnRef: "a-1", answer });

describe("trailing backslash", () => {
  // @covers FR-01.10
  it("is dropped, so Enter submits instead of continuing the line, and the hash covers what is written", async () => {
    expect(sanitiseAnswer("C:\\temp\\")).toBe("C:\\temp");
    expect(sanitiseAnswer("done \\ \\")).toBe("done");
    expect(sanitiseAnswer("a\\b")).toBe("a\\b");
    make();
    const res = await post("Yes, publish it.\\");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(h.writes[0].data).toBe("\x1b[200~(from Weekly watcher) Yes, publish it.\x1b[201~\r");
    expect(body.writtenHash).toBe(textAnswerBytes("Weekly watcher", "Yes, publish it.").writtenHash);
  });

  // @covers FR-01.10
  it("an answer that is only backslashes is an empty answer", async () => {
    make();
    const res = await post("\\\\");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ reason: "empty_answer" });
    expect(h.writes).toEqual([]);
  });
});

describe("a chunked write that fails", () => {
  // @covers FR-01.10
  it("is 503 answer_write_failed, the bracketed paste is closed, the turn stays spent and Mission does not claim delivery", async () => {
    make();
    h.ptyManager.write.mockImplementationOnce((_id: string, data: string, from?: "operator" | "server", onDone?: (err?: Error) => void) => {
      h.writes.push({ data, from });
      onDone?.(new Error("EIO on chunk 3"));
    });
    const res = await post("Yes, publish it.");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "answer_write_failed" });
    expect(h.writes.map((w) => w.data)).toEqual(["\x1b[200~(from Weekly watcher) Yes, publish it.\x1b[201~\r", "\x1b[201~"]);
    const again = await post("Yes, publish it.");
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ reason: "already_answered" });
    const { answers } = await (await h.lines()).json();
    expect(answers).toMatchObject([{ kind: "text", landed: false }]);
  });

  // @covers FR-01.10
  it("a write that never reports back ends the request instead of holding the task's lock", async () => {
    make();
    h.ptyManager.write.mockImplementationOnce((_id: string, data: string, from?: "operator" | "server") => void h.writes.push({ data, from }));
    const res = await post("Yes, publish it.");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "answer_write_failed" });
    // The burst is told to stop (so its submit chunk never goes out late) and the paste is closed behind it.
    const abort = h.ptyManager.write.mock.calls[0][4] as () => boolean;
    expect(abort()).toBe(true);
    expect(h.writes).toHaveLength(2);
    expect(h.writes[1].data).toBe("\x1b[201~");
  });

  // @covers FR-01.10
  it("a write refused because another burst is draining closes no paste (none was opened)", async () => {
    make();
    h.ptyManager.write.mockImplementationOnce((_id: string, data: string, from?: "operator" | "server", onDone?: (err?: Error) => void) => {
      h.writes.push({ data, from });
      onDone?.(new Error("a write is already draining"));
    });
    expect((await post("Yes, publish it.")).status).toBe(503);
    expect(h.writes).toHaveLength(1);
  });
});

describe("the input box is anchored to its structure", () => {
  const box = (row: string, ...more: string[]) => ["● Done.", "", "╭────────────────────────────╮", `│ ${row.padEnd(26)} │`, ...more.map((r) => `│ ${r.padEnd(26)} │`), "╰────────────────────────────╯", "  ? for shortcuts"].join("\n");

  // @covers FR-01.10
  it("an empty box is empty; the whole-row placeholder is empty", () => {
    expect(readScreen(PROMPT_SCREEN)).toEqual({ kind: "prompt", inputEmpty: true });
    expect(readScreen(box('> Try "fix lint errors"'))).toEqual({ kind: "prompt", inputEmpty: true });
  });

  // @covers FR-01.10
  it("bash and memory mode, a multi-line draft with an empty first line, and a draft after the placeholder are not empty", () => {
    expect(readScreen(box("!"))).toEqual({ kind: "prompt", inputEmpty: false });
    expect(readScreen(box("# remember this"))).toEqual({ kind: "prompt", inputEmpty: false });
    expect(readScreen(box(">", "second line of a draft"))).toEqual({ kind: "prompt", inputEmpty: false });
    expect(readScreen(box('> Try "x" and then my own words'))).toEqual({ kind: "prompt", inputEmpty: false });
  });

  // @covers FR-01.10
  it("an older echoed prompt above a mode-glyph box does not make the box read as empty", () => {
    const screen = ["> an earlier prompt, echoed in the history", "● ok", "╭──────────╮", "│ !        │", "╰──────────╯"].join("\n");
    expect(readScreen(screen)).toEqual({ kind: "prompt", inputEmpty: false });
    expect(readScreen("> old\n● ok\n! ls\n  ? for shortcuts")).toEqual({ kind: "prompt", inputEmpty: false });
  });

  // @covers FR-01.10
  it("a screen without borders is read by its lowest glyph row, and only footer hints may follow it", () => {
    expect(readScreen("● Done.\n\n> \n  ? for shortcuts")).toEqual({ kind: "prompt", inputEmpty: true });
    expect(readScreen("● Done.\n\n> \nsome draft line")).toEqual({ kind: "prompt", inputEmpty: false });

  });

  // @covers FR-01.10
  it("the lowest box is the input only if nothing but footer hints or rules lies below it", () => {
    const empty = "╭────╮\n│ >  │\n╰────╯";
    const rule = "──────────";
    expect(readScreen(`● Done.\n${empty}\n  ? for shortcuts`)).toEqual({ kind: "prompt", inputEmpty: true });
    // an empty box above a rule-framed input that holds a draft is not the input
    expect(readScreen(`● Done.\n${empty}\n${rule}\n> half a draft\n${rule}`)).toEqual({ kind: "prompt", inputEmpty: false });
    // rule-framed: empty reads empty, a draft does not
    expect(readScreen(`● Done.\n${rule}\n> \n${rule}\n  ? for shortcuts`)).toEqual({ kind: "prompt", inputEmpty: true });
    expect(readScreen(`● Done.\n${rule}\n> draft\n${rule}`)).toEqual({ kind: "prompt", inputEmpty: false });
  });

  const manual = "⏸ manual mode on · ? for shortcuts · ← for agents";
  // @covers FR-01.10
  it("allows only the managed resume idle shape with exactly one empty status row", () => {
    const idle = "❯\n──────────\n\n⏸ manual mode on · ← for agents";
    expect(readScreen(idle)).toEqual({ kind: "prompt", inputEmpty: false });
    expect(readScreen(idle + "\n\n", true)).toEqual({ kind: "prompt", inputEmpty: true });
    for (const bad of [idle.replace("❯", "❯ draft"), idle.replace("──────────", ""), idle.replace("\n\n", "\n"),
      idle.replace("\n\n", "\n\n\n"), idle.replace("\n\n", "\nstatus\n"), idle + ".", idle + "\nmore",
      "esc to interrupt\n" + idle, "Enter to confirm\n" + idle, "Do you trust the files in this folder\n" + idle]) {
      expect(readScreen(bad, true)).not.toEqual({ kind: "prompt", inputEmpty: true });
    }
  });

  const line = "─".repeat(20);
  const prompt = `❯\n${line}\n${manual}`;

  // @covers FR-01.10
  it("accepts the exact manual mode footer only below an empty glyph and a rule", () => {
    expect(readScreen(`❯  \n${line}  \n  ${manual}  \n\n`)).toEqual({ kind: "prompt", inputEmpty: true });
    for (const text of [
      `❯ draft\n${line}\n${manual}`, `❯\nwrapped draft\n${line}\n${manual}`, `❯ Try "go"\n${line}\n${manual}`,
      `${prompt}\n${manual}`, `${prompt}\nextra`, `${prompt}.`, `❯\n${manual}`, `│ ❯ │\n│ ${line} │\n${manual}`,
      prompt.replace("·", "-"), prompt.replace("❯", "!"), prompt.replace("❯", "#"),
    ]) expect(readScreen(text)).toEqual({ kind: "prompt", inputEmpty: false });
  });

  // @covers FR-01.10
  it("does not treat the manual footer as readiness over trust, permissions, a menu or busy state", () => {
    for (const cue of ["Do you trust the files in this folder", "Do you want to proceed?\n❯ 1. Yes", "Enter to confirm", "esc to interrupt"]) {
      expect(readScreen(`${cue}\n${prompt}`).kind).not.toBe("prompt");
    }
  });
});
