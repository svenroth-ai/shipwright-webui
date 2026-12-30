import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { SwChangeDetail } from "./sw-change-reader.js";
import { SW_NO_STEPS, swChatFrame } from "./sw-chat.js";

const root = mkdtempSync(path.join(tmpdir(), "sw-chat-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const report = (step: string, reason: string) => JSON.stringify({ step, reason });

function runs(name: string, folders: Array<{ lines: string[]; ended?: boolean; code?: number }>): string {
  const dir = path.join(root, name);
  folders.forEach(({ lines, ended, code = 2 }, i) => {
    const folder = path.join(dir, `2026-01-0${i + 1}T00-00-00-000Z`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "output.log"), `${lines.join("\n")}\n`);
    if (ended) writeFileSync(path.join(folder, "exit.json"), JSON.stringify({ code }));
  });
  return dir;
}

const change = (extra: object = {}) =>
  ({ schema_version: 1, id: "one", run_active: false, ...extra }) as unknown as SwChangeDetail;
const frameOf = (c: SwChangeDetail | null, dir: string, error: string | null = null) => swChatFrame("p1", { change: c, error }, dir);
const texts = (dir: string, c = change()) => frameOf(c, dir).items.map((i) => i.text);

describe("the chat frame of a 2.0 change", () => {
  // @covers FR-01.86
  it("has one line per step of the runs started here, oldest first, and skips what is no report", () => {
    const dir = runs("two", [
      { lines: [report("plan", "Write the plan"), "client noise", "{not json", report("stop", "A question")], ended: true },
      { lines: [report("implement", "Build it"), report("wait", "Checks"), report("wait", "Checks"), report("Delivered", "Merged")], ended: true, code: 0 },
    ]);
    expect(texts(dir)).toEqual(["Plan: Write the plan", "Stop: A question", "Implement: Build it", "Wait: Checks", "Delivered: Merged"]);
  });

  // @covers FR-01.86
  it("leaves out a step that was announced and never finished: working, broken down or killed", () => {
    const lines = [report("plan", "Write the plan"), report("implement", "Build it")];
    expect(texts(runs("working", [{ lines }]), change({ run_active: true }))).toEqual(["Plan: Write the plan"]);
    const crashed = texts(runs("crashed", [{ lines, ended: true, code: 1 }]));
    expect(crashed[0]).toBe("Plan: Write the plan");
    expect(crashed).not.toContain("Implement: Build it");
    expect(crashed.at(-1)).toMatch(/^The last run stopped: /);
  });

  // @covers FR-01.86
  it("says when the last read failed and the frame is older", () => {
    expect(frameOf(change(), path.join(root, "absent"), "boom").items.map((i) => i.text)).toEqual([SW_NO_STEPS, "The last read failed: boom"]);
  });

  // @covers FR-01.86
  it("gives a guided run one line per finished step: its result, and not the step it only announced", () => {
    const dir = runs("guided", [
      { lines: [report("plan", "Write the plan"), report("plan", "verified"), report("implement", "Build it")], ended: true, code: 4 },
      { lines: [report("implement", "Build it"), report("implement", "failed: red"), report("implement", "Build it")], ended: true, code: 4 },
      { lines: [report("test", "Run them"), report("test", "passed"), report("review-approval", "Someone approves")], ended: true, code: 3 },
    ]);
    expect(texts(dir, change({ mode: "guided" }))).toEqual(["Plan: verified", "Implement: failed: red", "Test: passed"]);
  });

  // @covers FR-01.86
  it("keeps one line for a guided delivery and the reason of a reviewer that was unavailable", () => {
    const dir = runs("guided-more", [
      { lines: [report("deliver", "Publish it"), report("deliver", "published"), report("deliver", "auto-merge requested"), report("wait", "Checks")], ended: true, code: 4 },
      { lines: [report("review-plan", "Review it"), report("review-plan", "Reviewer unavailable: none")], ended: true, code: 3 },
    ]);
    const lines = ["Deliver: auto-merge requested", "Review-plan: Reviewer unavailable: none"];
    expect(texts(dir, change({ mode: "guided" }))).toEqual(lines);
    expect(texts(dir, change({ mode: "autonomous" })).at(-1)).toBe(lines[1]);
  });

  // @covers FR-01.86
  it("says so when no run was started here, and still lists what the change asks", () => {
    const asked = change({
      question: { question: "Which colour?", answer_kind: "decision", decision: { id: "d1", question: "Which colour?", type: "product", affected: ["a"] } },
      confirmation: { question: "Right?", answer: "Yes", proposal: "Do it", decision_id: "d2", delta_digest: "abc", confirmation_fingerprint: "f" },
    });
    const frame = frameOf(asked, path.join(root, "absent"));
    expect(frame.items.map((i) => i.text)).toEqual([SW_NO_STEPS]);
    expect(frame.entries.map((e) => e.action?.type)).toEqual(["answer", "confirm"]);
    expect(frame.entries[0]).toMatchObject({ projectId: "p1", refId: "one" });
  });

  // @covers FR-01.86
  it("is empty while the change is not read yet, and says why when it cannot be", () => {
    expect(frameOf(null, root)).toEqual({ items: [], entries: [] });
    expect(frameOf(null, root, "boom").items.map((i) => i.text)).toEqual(["Shipwright 2.0 status could not be read: boom"]);
  });
});
