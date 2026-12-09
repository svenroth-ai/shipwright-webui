/**
 * What a Triage row offers in its menu and swipe (FR-01.38): forms are only
 * opened, never sent, and the set depends on a linked Fix-now task.
 */
import { describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { entry } from "../../test/triageFixtures";
import { triageRowActions } from "./triageRowActions";

const item = entry("p1", { id: "trg-r1" }).item;

function build(over: { task?: ExternalTask; status?: "triage" | "snoozed"; writeDisabled?: boolean; campaign?: boolean } = {}) {
  const openAction = vi.fn();
  const a = {
    writeDisabled: over.writeDisabled ?? false,
    dismissing: false,
    showCampaignCta: over.campaign ?? false,
    campaignStatus: over.campaign ? "draft" : null,
    startCampaign: vi.fn(),
    startingCampaign: false,
    fixNow: vi.fn(),
    fixNowLoading: false,
    dismiss: vi.fn(),
  } as unknown as Parameters<typeof triageRowActions>[0]["a"];
  const result = triageRowActions({
    projectId: "p1",
    item: over.status ? { ...item, status: over.status } : item,
    task: over.task,
    a,
    writing: false,
    openAction,
  });
  return { ...result, openAction, a };
}

const run = (r: ReturnType<typeof build>, id: string) => r.actions.find((x) => x.id === id)!.onSelect();

// @covers FR-01.38
describe("triageRowActions", () => {
  it("lists every action; a swipe shows Fix now one way and Snooze the other", () => {
    const r = build();
    expect(r.actions.map((x) => x.id)).toEqual(["primary", "promote", "snooze", "dismiss", "edit", "copy"]);
    expect(r.leading).toEqual(["primary"]);
    expect(r.trailing).toEqual(["snooze"]);
  });

  it("opens a form for Promote, Snooze, Dismiss and Edit and sends nothing", () => {
    const r = build();
    for (const id of ["promote", "snooze", "dismiss", "edit"]) run(r, id);
    expect(r.openAction.mock.calls.map(([q]) => q.kind)).toEqual(["promote", "snooze", "dismiss", "edit"]);
    expect(r.a.dismiss).not.toHaveBeenCalled();
  });

  it("offers Resolve (with the task in the reason) and Dismiss once a task is linked", () => {
    const r = build({ task: { title: "Repair export" } as ExternalTask });
    expect(r.actions.map((x) => x.id)).toEqual(["primary", "dismiss", "edit", "copy"]);
    expect(r.trailing).toEqual(["dismiss"]);
    run(r, "primary");
    expect(r.openAction).toHaveBeenCalledWith(expect.objectContaining({ kind: "resolve", reason: "Resolved via task: Repair export" }));
  });

  it("disables the writing actions while writing is unavailable", () => {
    const r = build({ writeDisabled: true });
    const disabled = r.actions.filter((x) => x.disabled).map((x) => x.id);
    expect(disabled).toEqual(["promote", "snooze", "dismiss", "edit"]);
  });

  it("keeps Start campaign out of the swipe: it launches work at once", () => {
    const r = build({ campaign: true });
    expect(r.actions[0]!.label).toBe("Start campaign");
    expect(r.leading).toEqual([]);
  });

  it("offers nothing for a parked item", () => {
    expect(build({ status: "snoozed" }).actions).toEqual([]);
  });
});
