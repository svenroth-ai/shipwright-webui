import { describe, expect, it } from "vitest";

import {
  INITIAL_STATE,
  assistantWizardReducer,
  buildAssistantRecord,
  finishCheck,
  slugify,
  type AssistantWizardAnswers,
} from "./assistantWizardState";

const READY: AssistantWizardAnswers = {
  ...INITIAL_STATE.answers,
  purpose: "Publishes the approved plan",
  skillChoice: { kind: "folder", folder: "C:\\skills\\content-publisher" },
  checkedSkill: "content-publisher",
  name: "Content publisher",
  id: "content-publisher",
  outputName: "published post",
};

describe("buildAssistantRecord — the `state create` record (AS-13)", () => {
  // @covers FR-01.73
  it("proposes + wake 'Content plan approved — Content planner' stores the output_approved event and approver you", () => {
    const { id, record } = buildAssistantRecord({
      ...READY,
      stage: "proposes",
      wakeKind: "event",
      wakeEvent: { type: "output_approved", from: "content-planner", label: "Content plan approved — Content planner" },
      approver: "you",
    });
    expect(id).toBe("content-publisher");
    expect(record.stage).toBe("proposes");
    expect(record.wake).toEqual({ event: { type: "output_approved", from: "content-planner" } });
    expect(record.approver).toBe("you");
    expect(record).not.toHaveProperty("charter_path");
    // Leadwright resolves learnings_path below <leadsRoot>/<id>/, so it is relative to the assistant's own folder.
    expect(record.learnings_path).toBe("learnings.md");
  });

  // @covers FR-01.73
  it("in watches the approver is not sent at all", () => {
    const { record } = buildAssistantRecord({ ...READY, stage: "watches", approver: "superior", reportsTo: "content-planner" });
    expect(record).not.toHaveProperty("approver");
    expect(record.stage).toBe("watches");
  });

  // @covers FR-01.73
  it("approved by the assistant above it stores the reports_to id; a fixed event stores no `from`; a schedule stores the cron", () => {
    expect(buildAssistantRecord({ ...READY, stage: "acts", approver: "superior", reportsTo: "content-planner" }).record.approver).toBe("content-planner");
    expect(buildAssistantRecord({ ...READY, wakeKind: "event", wakeEvent: { type: "triage_entry", from: null, label: "x" } }).record.wake).toEqual({ event: { type: "triage_entry" } });
    expect(buildAssistantRecord(READY).record.wake).toEqual({ schedule: "0 8 * * 1-5" });
  });

  // @covers FR-01.73
  it("roots are one absolute path per line; an empty budget is no cap", () => {
    const { record } = buildAssistantRecord({ ...READY, readRoots: "C:\\work\\a\n\n  /srv/b  \n", budgetUsd: "" });
    expect(record.readRoots).toEqual(["C:\\work\\a", "/srv/b"]);
    expect(record.budget).toEqual({ window: "rolling-7d", usd: null, pause_at: 0.85, hard_stop_at: 0.95, learning_model: "inherit" });
  });
});

describe("finishCheck — when Finish may run", () => {
  // @covers FR-01.73
  it("an intent task that exists and is not done or failed blocks Finish", () => {
    const withTask = { ...READY, checkTaskId: "0b3c9a8e-0000-4000-8000-000000000001" };
    expect(finishCheck(withTask, [], "pending").ok).toBe(false);
    expect(finishCheck(withTask, [], undefined).blocker).toMatch(/still running/);
    expect(finishCheck(withTask, [], "done").ok).toBe(true);
    expect(finishCheck(withTask, [], "failed").ok).toBe(true);
    expect(finishCheck(READY, [], undefined).ok).toBe(true);
  });

  // @covers FR-01.73
  it("refuses an existing id, a relative root and 'approved by the assistant above it' with no place above", () => {
    expect(finishCheck(READY, ["content-publisher"], undefined).ok).toBe(false);
    expect(finishCheck({ ...READY, writeRoots: "relative/dir" }, [], undefined).ok).toBe(false);
    expect(finishCheck({ ...READY, stage: "proposes", approver: "superior", reportsTo: null }, [], undefined).ok).toBe(false);
    expect(finishCheck({ ...READY, checkedSkill: null }, [], undefined).ok).toBe(false);
  });
});

describe("reducer", () => {
  // @covers FR-01.73
  it("derives the id from the name until the operator edits it; a new skill drops the old check but never the intent task", () => {
    let s = assistantWizardReducer(INITIAL_STATE, { t: "setName", name: "Content Planner!" });
    expect(s.answers.id).toBe("content-planner");
    s = assistantWizardReducer(s, { t: "setId", id: "planner" });
    s = assistantWizardReducer(s, { t: "setName", name: "Other" });
    expect(s.answers.id).toBe("planner");
    s = assistantWizardReducer({ ...s, answers: { ...s.answers, checkedSkill: "x", checkTaskId: "t" } }, { t: "pickSkill", choice: { kind: "folder", folder: "/s" } });
    expect(s.answers.checkedSkill).toBeNull();
    expect(s.answers.checkTaskId).toBe("t");
    // Re-picking the same skill keeps the check too.
    const same = assistantWizardReducer({ ...s, answers: { ...s.answers, checkedSkill: "x" } }, { t: "pickSkill", choice: { kind: "folder", folder: "/s" } });
    expect(same.answers.checkedSkill).toBe("x");
    expect(finishCheck({ ...READY, checkTaskId: "t" }, [], "pending").ok).toBe(false);
    expect(slugify("  --Ab C--  ")).toBe("ab-c");
  });
});

describe("budgetUsd — an empty field is unlimited and zero stops starts", () => {
  // @covers FR-01.73
  it("preserves zero as a stop and rejects malformed and negative amounts", async () => {
    const { budgetUsd, modelBudgetBlocker } = await import("./assistantWizardState");
    expect(budgetUsd("25")).toBe(25);
    expect(budgetUsd("0")).toBe(0);
    expect(buildAssistantRecord({ ...READY, budgetUsd: "0.00" }).record).toMatchObject({ budget: { usd: 0 } });
    expect(finishCheck({ ...READY, budgetUsd: "0" }, [], undefined).ok).toBe(true);
    expect(modelBudgetBlocker({ ...READY, budgetUsd: "12" }, {}, ["claude-sonnet-5-5"])).toBeTruthy();
    expect(modelBudgetBlocker({ ...READY, budgetUsd: "12" }, { defaultModel: "sonnet" }, ["claude-sonnet-5-5"])).toBeTruthy();
    expect(modelBudgetBlocker({ ...READY, budgetUsd: "12" }, { defaultModel: "claude-sonnet-5-5" }, ["claude-sonnet-5-5"])).toBeUndefined();
    const priced = { ...READY, budgetUsd: "12", budgetModel: "claude-sonnet-5-5" };
    expect(finishCheck(priced, [], undefined).ok).toBe(true);
    expect(buildAssistantRecord(priced).record).toMatchObject({ budget: { usd: 12, launch_model: "claude-sonnet-5-5" } });
    expect(budgetUsd(" 12.50 ")).toBe(12.5);
    for (const bad of ["1e999", "0x10", "-5", "abc", "1e3"]) expect(budgetUsd(bad)).toBeNull();
    expect(finishCheck({ ...READY, budgetUsd: "1e999" }, [], undefined).ok).toBe(false);
  });
});

describe("taskPollingStopped — when the operator may stop waiting for an unreadable task", () => {
  // @covers FR-01.73
  it("only after three reads failed in a row and the last read failed", async () => {
    const { taskPollingStopped } = await import("./useAssistantWizardQueries");
    expect(taskPollingStopped(true, 1)).toBe(false);
    expect(taskPollingStopped(true, 3)).toBe(true);
    expect(taskPollingStopped(false, 5)).toBe(false);
  });
});
