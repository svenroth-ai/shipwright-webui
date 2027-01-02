import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { SwChangeDetail } from "./sw-change-reader.js";
import { SW_EARLIER, SW_NO_STEPS, SW_UNREAD_RECORDS, swChatFrame } from "./sw-chat.js";

const root = mkdtempSync(path.join(tmpdir(), "sw-chat-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const report = (step: string, reason: string) => JSON.stringify({ step, reason });

/** Run folders in the order given; `code`: the run ended with it, absent: no exit record. */
function runs(name: string, folders: Array<{ lines: string[]; code?: number | null; emptied?: boolean }>): string {
  const dir = path.join(root, name);
  folders.forEach(({ lines, code, emptied }, i) => {
    const folder = path.join(dir, `2026-01-0${i + 1}T00-00-00-000Z`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "output.log"), `${lines.join("\n")}\n`);
    if (code !== undefined) writeFileSync(path.join(folder, "exit.json"), JSON.stringify({ code }));
    if (emptied) writeFileSync(path.join(folder, "emptied"), "");
  });
  return dir;
}

const change = (extra: object = {}) =>
  ({ schema_version: 1, id: "one", run_active: false, ...extra }) as unknown as SwChangeDetail;
const frameOf = (c: SwChangeDetail | null, dir: string, error: string | null = null, stopping: string | null = null) =>
  swChatFrame("p1", { change: c, error }, dir, stopping);
const texts = (dir: string, c = change()) => frameOf(c, dir).items.map((i) => i.text);

describe("the chat frame of a 2.0 change", () => {
  it("has one line per step, oldest run first, and one for attempts in a row", () => {
    const dir = runs("two", [
      { lines: [report("plan", "Write the plan"), "client noise", "{not json", report("implement", "Build it"), report("implement", "Build it"), report("implement", "Build it"), report("test", "Run them"), report("Delivered", "Merged")], code: 0 },
      { lines: [report("wait", "Checks"), report("wait", "Checks"), report("Delivered", "Merged")], code: 0 },
    ]);
    expect(texts(dir)).toEqual(["Plan: Write the plan", "Implement: Build it", "Test: Run them", "Delivered: Merged", "Wait: Checks", "Delivered: Merged"]);
  });

  it("gives a stop its own line and leaves the finished step before it as announced", () => {
    const stopped = (name: string, step: string, reason: string) =>
      texts(runs(name, [{ lines: [report("plan", "Write the plan"), report(step, "Do it"), report("stop", reason)], code: 2 }]), change({ next_step: "stop" })).slice(0, 3); // the run failure warning follows where no card asks
    expect(stopped("operator", "implement", "Stopped by the operator")).toEqual(["Plan: Write the plan", "Implement: Do it", "Stop: Stopped by the operator"]);
    expect(stopped("wording", "review-plan", "Confirm the wording")).toEqual(["Plan: Write the plan", "Review-plan: Do it", "Stop: Confirm the wording"]);
  });

  // @covers FR-01.86
  it("says a stop once where the card below gives its reason", () => {
    const dir = runs("once", [{ lines: [report("plan", "Write the plan"), report("stop", "Stopped by the operator")], code: 2 }]);
    const question = (asked: string) => change({
      next_step: "stop",
      question: { stop: "**Stopped:** " + asked, question: asked, answer_kind: "resume" },
    });
    const same = frameOf(question("Stopped by the operator"), dir);
    expect(same.entries.map((entry) => entry.action?.type)).toEqual(["resume"]);
    expect(same.items.map((i) => i.text)).toEqual(["Plan: Write the plan"]);
    // A card about something else leaves the line where it is.
    expect(frameOf(question("Another stop"), dir).items.map((i) => i.text)).toContain("Stop: Stopped by the operator");
  });

  it("names the step a run works on apart, and claims nothing where that is unknown", () => {
    const dir = runs("working", [{ lines: [report("plan", "Write the plan"), report("implement", "Build it")] }]);
    const working = frameOf(change({ run_active: true }), dir);
    expect(working.items.map((i) => i.text)).toEqual(["Plan: Write the plan"]);
    expect(working.working).toBe("Implement: Build it");
    const unknown = frameOf(change({ run_active: null }), dir);
    expect(unknown.items.map((i) => i.text)).toEqual(["Plan: Write the plan"]);
    expect(unknown.working).toBeUndefined();
  });

  it("shows the step of a run that broke down or was killed as not finished", () => {
    const lines = [report("plan", "Write the plan"), report("implement", "Build it")];
    const crashed = texts(runs("crashed", [{ lines, code: 1 }]));
    expect(crashed.slice(0, 2)).toEqual(["Plan: Write the plan", "Implement (not finished): Build it"]);
    expect(crashed.at(-1)).toMatch(/^The last run stopped: /);
    expect(texts(runs("killed", [{ lines }]))[1]).toBe("Implement (not finished): Build it");
  });

  it("says nothing about a failed last run where the change is delivered or a run may be working", () => {
    const dir = runs("late", [{ lines: [report("wait", "Checks"), report("stop", "Wait timed out")], code: 2 }]);
    expect(texts(dir).at(-1)).toBe("The last run stopped: Wait timed out");
    for (const quiet of [{ delivery: { status: "delivered" } }, { run_active: null }, { run_active: true }]) {
      expect(texts(dir, change(quiet))).toEqual(["Wait: Checks", "Stop: Wait timed out"]);
    }
  });

  it("gives a guided run one line per step: its result, and not the step it only announced", () => {
    const dir = runs("guided", [
      { lines: [report("plan", "Write the plan"), report("plan", "verified"), report("implement", "Build it")], code: 4 },
      { lines: [report("implement", "Build it"), report("implement", "failed: red"), report("implement", "Build it")], code: 4 },
      { lines: [report("test", "Run them"), report("test", "passed"), report("review-approval", "Someone approves")], code: 3 },
      { lines: [report("deliver", "Publish it"), report("deliver", "published"), report("deliver", "auto-merge requested"), report("wait", "Checks")], code: 4 },
      { lines: [report("review-plan", "Review it"), report("review-plan", "Reviewer unavailable: none")], code: 3 },
    ]);
    expect(texts(dir, change({ mode: "guided" }))).toEqual([
      "Plan: verified", "Implement: failed: red", "Test: passed", "Deliver: auto-merge requested", "Review-plan: Reviewer unavailable: none",
    ]);
  });

  it("says that earlier lines are gone once a log was emptied or older runs are left out", () => {
    const one = { lines: [report("plan", "Write the plan"), report("Delivered", "Merged")], code: 0 };
    expect(texts(runs("emptied", [{ ...one, emptied: true }]))[0]).toBe(SW_EARLIER);
    expect(texts(runs("six", [one, one, one, one, one, one]))[0]).toBe(SW_EARLIER);
    expect(texts(runs("whole", [one]))[0]).toBe("Plan: Write the plan");
  });

  it("carries a requested stop, a failed read and unreadable records", () => {
    const frame = frameOf(change({ run_active: true, detail_diagnostics: [{}] }), path.join(root, "absent"), "boom", "Stops after this step.");
    expect(frame.items.map((i) => i.text)).toEqual([SW_NO_STEPS, SW_UNREAD_RECORDS, "The last read failed: boom", "Stops after this step."]);
  });

  it("says that no steps are reported only where the author said nothing either", () => {
    const turns = { error: null, entries: [{ number: 1, step: "plan", kind: "message" as const, text: "Hello" }] };
    const items = swChatFrame("p1", { change: change(), error: null }, path.join(root, "absent"), null, turns).items;
    expect(items.map((item) => (item.kind === "tool" ? item.name : item.text))).toEqual(["Plan:", "Hello"]);
  });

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

  it("is empty while the change is not read yet, and says why when it cannot be", () => {
    expect(frameOf(null, root)).toEqual({ items: [], entries: [] });
    expect(frameOf(null, root, "boom").items.map((i) => i.text)).toEqual(["Shipwright 2.0 status could not be read: boom"]);
  });
});

describe("waiting messages and restarts", () => {
  const A = "a".repeat(32);

  it("carries the core's waiting list, and none where the status has none", () => {
    const listed = [{ message_id: A, time: "2027-01-01T06:00:00+00:00", available: true, text: "go" }, { message_id: "b".repeat(32), time: "x", available: false }, { message_id: "bad" }];
    expect(frameOf(change({ waiting_messages: listed }), runs("waiting", [])).waiting)
      .toEqual([{ messageId: A, time: Date.parse(listed[0]!.time!), text: "go" }, { messageId: "b".repeat(32) }]);
    expect(frameOf(change({ waiting_messages: null }), runs("waiting-null", [])).waiting).toBeUndefined();
  });

  const restarted = report("restart", "Shipwright's own code changed; start the loop again");

  it("shows nothing of a restart the run went on after", () => {
    const dir = runs("restarted", [{ lines: [report("plan", "Write the plan"), restarted, report("Delivered", "Merged")], code: 0 }]);
    expect(texts(dir)).toEqual(["Plan: Write the plan", "Delivered: Merged"]);
  });

  it("shows the sentence as an ordinary stop when no further restart is made", () => {
    const dir = runs("given-up", [{ lines: [report("plan", "Write the plan"), restarted], code: 6 }]);
    expect(texts(dir).slice(0, 2)).toEqual(["Plan: Write the plan", "Stop: Shipwright's own code changed; start the loop again"]);
    expect(texts(dir).join()).not.toContain("not finished");
  });
});
