/*
 * org-chart-lookup.test.ts — per-assistant schedule + parent lookup over
 * `<leadsRoot>/leadwright.json` (assistant-sessions WU B1; was
 * org-chart.json's `triggers.cron`).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, openSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { readLeadOrgInfo, readAllLeadOrgInfo, readLeadReportsTo } from "../org-chart-lookup.js";
import { resetLeadwrightStateCache } from "../../../core/leadwright-state-reader.js";
import { makeAssistant, writeAssistants, writeLeadwrightState } from "../../../test/leadwright-state-fixture.js";

let leadsRoot: string;

beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-chart-lookup-fixture-"));
  resetLeadwrightStateCache();
});

afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

describe("readLeadOrgInfo", () => {
  // @covers FR-01.71
  it("reports leadwright_absent when leadwright.json does not exist", () => {
    expect(readLeadOrgInfo(leadsRoot, "acme-lead")).toEqual({ ok: false, reason: "leadwright_absent" });
  });

  // @covers FR-01.71
  it("reports leadwright_invalid on malformed JSON", () => {
    writeLeadwrightState(leadsRoot, "{not json");
    expect(readLeadOrgInfo(leadsRoot, "acme-lead")).toEqual({ ok: false, reason: "leadwright_invalid" });
  });

  // @covers FR-01.71
  it("reports lead_not_found when the assistant id is missing", () => {
    writeAssistants(leadsRoot, { "other-lead": makeAssistant("other-lead") });
    expect(readLeadOrgInfo(leadsRoot, "acme-lead")).toEqual({ ok: false, reason: "lead_not_found" });
  });

  // @covers FR-01.71
  it("returns the schedule + reportsTo for a schedule-woken assistant", () => {
    writeAssistants(leadsRoot, {
      "parent-lead": makeAssistant("parent-lead"),
      "acme-lead": makeAssistant("acme-lead", { wake: { schedule: "*/15 * * * *" }, reports_to: "parent-lead" }),
    });
    expect(readLeadOrgInfo(leadsRoot, "acme-lead")).toEqual({ ok: true, cron: "*/15 * * * *", reportsTo: "parent-lead" });
  });

  // @covers FR-01.71
  it("an archived parent reads as the operator on the chart, while the audit lookup keeps the declared parent (WU B2)", () => {
    writeAssistants(leadsRoot, {
      "parent-lead": makeAssistant("parent-lead", { status: "archived", statusBeforeArchive: "active" }),
      "acme-lead": makeAssistant("acme-lead", { reports_to: "parent-lead" }),
    });
    expect(readLeadOrgInfo(leadsRoot, "acme-lead")).toMatchObject({ ok: true, reportsTo: null });
    expect(readLeadReportsTo(leadsRoot, "acme-lead")).toEqual({ resolved: true, parent: "parent-lead" });
  });

  // @covers FR-01.71
  it("the audit lookup says unresolved, not 'the operator', for an unreadable state or an unknown id (WU B2)", () => {
    expect(readLeadReportsTo(leadsRoot, "acme-lead")).toEqual({ resolved: false });
    writeAssistants(leadsRoot, { "other-lead": makeAssistant("other-lead") });
    expect(readLeadReportsTo(leadsRoot, "acme-lead")).toEqual({ resolved: false });
    expect(readLeadReportsTo(leadsRoot, "other-lead")).toEqual({ resolved: true, parent: null });
  });

  // @covers FR-01.71
  it("reports not_scheduled for an event-woken assistant — it has no cadence, nothing is broken", () => {
    writeAssistants(leadsRoot, { "acme-lead": makeAssistant("acme-lead", { wake: { event: { type: "triage_entry" } } }) });
    expect(readLeadOrgInfo(leadsRoot, "acme-lead")).toEqual({ ok: false, reason: "not_scheduled" });
  });

  // @covers FR-01.71
  it("reports leadwright_symlink for a symlinked leadwright.json (injected ELOOP open)", () => {
    writeAssistants(leadsRoot, { "acme-lead": makeAssistant("acme-lead") });
    const fakeOpen = (() => {
      const err = new Error("ELOOP: too many symbolic links encountered") as NodeJS.ErrnoException;
      err.code = "ELOOP";
      throw err;
    }) as unknown as typeof import("node:fs").openSync;
    expect(readLeadOrgInfo(leadsRoot, "acme-lead", fakeOpen)).toEqual({ ok: false, reason: "leadwright_symlink" });
  });
});

describe("readAllLeadOrgInfo", () => {
  // @covers FR-01.71
  it("readAllLeadOrgInfo reports leadwright_absent when leadwright.json does not exist", () => {
    expect(readAllLeadOrgInfo(leadsRoot)).toEqual({ ok: false, reason: "leadwright_absent" });
  });

  // @covers FR-01.71
  it("forLead() matches readLeadOrgInfo()'s per-assistant result for every assistant", () => {
    writeAssistants(leadsRoot, {
      "acme-lead": makeAssistant("acme-lead", { wake: { schedule: "*/15 * * * *" } }),
      "beta-lead": makeAssistant("beta-lead", { wake: { schedule: "0 9 * * *" }, reports_to: "acme-lead" }),
      "event-lead": makeAssistant("event-lead", { wake: { event: { type: "output_approved", from: "acme-lead" } } }),
    });
    const result = readAllLeadOrgInfo(leadsRoot);
    if (!result.ok) throw new Error("expected ok:true");

    expect(result.forLead("acme-lead")).toEqual({ ok: true, cron: "*/15 * * * *", reportsTo: null });
    expect(result.forLead("beta-lead")).toEqual({ ok: true, cron: "0 9 * * *", reportsTo: "acme-lead" });
    expect(result.forLead("event-lead")).toEqual({ ok: false, reason: "not_scheduled" });
    expect(result.forLead("ghost-lead")).toEqual({ ok: false, reason: "lead_not_found" });
  });

  // @covers FR-01.71
  it("opens the file once regardless of how many assistants are looked up (the N+1 fix)", () => {
    writeAssistants(leadsRoot, { "acme-lead": makeAssistant("acme-lead") });
    let opens = 0;
    const countingOpen = ((...args: Parameters<typeof openSync>) => {
      opens++;
      return openSync(...args);
    }) as typeof openSync;

    const result = readAllLeadOrgInfo(leadsRoot, countingOpen);
    if (!result.ok) throw new Error("expected ok:true");
    result.forLead("acme-lead");
    result.forLead("acme-lead");
    result.forLead("acme-lead");
    expect(opens).toBe(1);
  });
});
