import { describe, expect, it } from "vitest";

import { countDueItems } from "../../hooks/useReminders";
import { makeDue, makeReminderItem } from "./__fixtures__/reminder-fixtures";
import { reminderProblems } from "./reminderProblems";

// @covers FR-01.76
describe("reminderProblems", () => {
  it("is quiet for clean answers", () => {
    expect(reminderProblems([makeDue({ projectId: "a" })], false).any).toBe(false);
  });

  it("names a project whose tool could not answer (never nothing due)", () => {
    const p = reminderProblems(
      [
        { projectId: "a", state: "unsupported-version" },
        { projectId: "b", state: "engine-unavailable", reason: "uv is not installed" },
      ],
      false,
    );
    expect(p.any).toBe(true);
    expect(p.unavailable.map((u) => u.projectId)).toEqual(["a", "b"]);
    expect(p.unavailable[1].reason).toBe("uv is not installed");
  });

  it("surfaces triageError next to the data that was read", () => {
    const p = reminderProblems(
      [makeDue({ projectId: "a", state: "degraded", triageError: "triage.jsonl: unreadable at line 12" })],
      false,
    );
    expect(p.triageErrors).toEqual([{ projectId: "a", detail: "triage.jsonl: unreadable at line 12" }]);
    expect(p.unavailable).toEqual([]);
  });

  it("counts damaged lines once per reminder store (a project sharing a store is skipped)", () => {
    const p = reminderProblems(
      [
        makeDue({ projectId: "a", state: "degraded", reminderCorruptLines: 2 }),
        makeDue({ projectId: "b", state: "degraded", reminderCorruptLines: 2, remindersSharedWithProjectId: "a" }),
      ],
      false,
    );
    expect(p.corruptLines).toBe(2);
  });

  it("a failed request is a problem too", () => {
    expect(reminderProblems(undefined, true)).toMatchObject({ requestFailed: true, any: true });
  });
});

// @covers FR-01.76
describe("reminderProblems: reminder tool not installed (a standalone WebUI)", () => {
  const notInstalled = (projectId: string) => ({ projectId, state: "engine-unavailable", notInstalled: true, reason: "The reminder engine isn't installed." });

  it("is no problem at all: not unavailable, not any, not cannotRead, but notSetUp", () => {
    const p = reminderProblems([notInstalled("a"), notInstalled("b")], false);
    expect(p).toMatchObject({ unavailable: [], any: false, cannotRead: false, notSetUp: true });
  });

  it("an installed tool that could not start (notInstalled false) stays a real problem", () => {
    const p = reminderProblems([{ projectId: "a", state: "engine-unavailable", notInstalled: false, reason: "uv couldn't start on this machine." }], false);
    expect(p).toMatchObject({ any: true, cannotRead: true, notSetUp: false });
    expect(p.unavailable.map((u) => u.projectId)).toEqual(["a"]);
  });

  it("one not-installed project next to a readable one is a REAL problem (its reminders must not vanish silently)", () => {
    const p = reminderProblems([notInstalled("a"), makeDue({ projectId: "b" })], false);
    expect(p).toMatchObject({ any: true, cannotRead: true, notSetUp: false });
    expect(p.unavailable.map((u) => u.projectId)).toEqual(["a"]);
  });

  it("notSetUp is false when nothing was answered or the request failed", () => {
    expect(reminderProblems(undefined, false).notSetUp).toBe(false);
    expect(reminderProblems([], false).notSetUp).toBe(false);
    expect(reminderProblems([notInstalled("a")], true).notSetUp).toBe(false);
  });
});

// @covers FR-01.76
describe("reminderProblems.cannotRead (the sidebar exclamation mark)", () => {
  it("is true when a project is unreadable, the request failed, or parked triage was not checked", () => {
    expect(reminderProblems([{ projectId: "a", state: "failed", reason: "boom" }], false).cannotRead).toBe(true);
    expect(reminderProblems([makeDue({ projectId: "a" })], true).cannotRead).toBe(true);
    const permission = makeDue({
      projectId: "a",
      state: "degraded",
      triageError: "the triage log could not be read (PermissionError)",
    });
    expect(reminderProblems([permission], false).cannotRead).toBe(true);
  });

  it("is false for a clean answer and for damaged lines alone (the rest was read)", () => {
    expect(reminderProblems([makeDue({ projectId: "a" })], false).cannotRead).toBe(false);
    expect(reminderProblems([makeDue({ projectId: "a", state: "degraded", reminderCorruptLines: 2 })], false).cannotRead).toBe(false);
    expect(reminderProblems(undefined, false).cannotRead).toBe(false);
  });
});

// @covers FR-01.76
describe("countDueItems (the sidebar alert)", () => {
  it("leaves out last known values: the number carries no mark", () => {
    expect(countDueItems([{ projectId: "p", state: "ok", items: [{}], lastKnown: true } as never])).toBe(0);
  });

  it("counts due reminders and expired parks of every readable project, nothing from an unreadable one", () => {
    const n = countDueItems([
      makeDue({ projectId: "a", items: [makeReminderItem(), makeReminderItem({ id: "rem-2" })] }),
      makeDue({ projectId: "b", state: "degraded", triageError: "x", items: [makeReminderItem({ id: "rem-3" })] }),
      { projectId: "c", state: "failed", reason: "boom" },
    ]);
    expect(n).toBe(3);
    expect(countDueItems(undefined)).toBe(0);
  });
});
