/*
 * org-chart.test.ts — GET /api/external/org/org-chart, projected from
 * `<leadsRoot>/leadwright.json` since assistant-sessions WU B1. No
 * org-chart.json exists in any of these leadsRoots unless a test plants one
 * to prove it is ignored.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Hono } from "hono";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { orgChartCore, registerOrgChartRoute } from "../org-chart.js";
import { resetLeadwrightStateCache } from "../../../core/leadwright-state-reader.js";
import {
  leadwrightStateDoc,
  makeAssistant,
  writeAssistants,
  writeLeadwrightState,
  type AssistantFixture,
} from "../../../test/leadwright-state-fixture.js";

let leadsRoot: string;

beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-chart-route-"));
  resetLeadwrightStateCache();
});

afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

function app(): Hono {
  const a = new Hono();
  registerOrgChartRoute(a, { leadsRoot });
  return a;
}

describe("GET /api/external/org/org-chart — from leadwright.json", () => {
  // @covers FR-01.71
  it("returns two assistants with stage and status, and no org-chart.json is needed", async () => {
    writeAssistants(leadsRoot, {
      planner: makeAssistant("planner", { name: "Planner", stage: "proposes" }),
      writer: makeAssistant("writer", { name: "Writer", reports_to: "planner", status: "inactive" }),
    });
    expect(existsSync(path.join(leadsRoot, "org-chart.json"))).toBe(false);

    const res = await app().request("/api/external/org/org-chart");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      version: 1,
      po: "you",
      leads: {
        planner: {
          domain: "planner",
          name: "Planner",
          reports_to: null,
          manages: ["writer"],
          skill: "planner",
          stage: "proposes",
          status: "active",
          output: "planner output",
          wake: { schedule: "0 * * * *", event: null, from: null },
        },
        writer: {
          domain: "writer",
          name: "Writer",
          reports_to: "planner",
          manages: [],
          skill: "writer",
          stage: "watches",
          status: "inactive",
          output: "writer output",
          wake: { schedule: "0 * * * *", event: null, from: null },
        },
      },
    });
  });

  // @covers FR-01.71
  it("a record without stage reads as watches (the schema default)", () => {
    const noStage: Partial<AssistantFixture> = { ...makeAssistant("planner") };
    delete noStage.stage;
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ planner: noStage as AssistantFixture }));
    const result = orgChartCore({ leadsRoot });
    expect(result.status === 200 && result.body.leads.planner.stage).toBe("watches");
  });

  // @covers FR-01.71
  it("names what wakes each assistant: a schedule, or the assistant whose approved output it waits for (WU 14A)", () => {
    writeAssistants(leadsRoot, {
      planner: makeAssistant("planner", { status: "inactive" }),
      writer: makeAssistant("writer", { wake: { event: { type: "output_approved", from: "planner" } } }),
      triage: makeAssistant("triage", { wake: { event: { type: "triage_entry" } } }),
    });
    const result = orgChartCore({ leadsRoot });
    if (result.status !== 200) throw new Error("expected 200");
    expect(result.body.leads.planner.wake).toEqual({ schedule: "0 * * * *", event: null, from: null });
    expect(result.body.leads.writer.wake).toEqual({ schedule: null, event: "output_approved", from: "planner" });
    expect(result.body.leads.triage.wake).toEqual({ schedule: null, event: "triage_entry", from: null });
  });

  // @covers FR-01.71
  it("leaves archived assistants off the chart and out of every manages list", () => {
    writeAssistants(leadsRoot, {
      planner: makeAssistant("planner"),
      gone: makeAssistant("gone", { reports_to: "planner", status: "archived", statusBeforeArchive: "active" }),
    });
    const result = orgChartCore({ leadsRoot });
    expect(result.status).toBe(200);
    if (result.status !== 200) return;
    expect(Object.keys(result.body.leads)).toEqual(["planner"]);
    expect(result.body.leads.planner.manages).toEqual([]);
  });

  // @covers FR-01.71
  it("an assistant whose parent is archived reports to the operator, never to a node the chart does not draw", () => {
    writeAssistants(leadsRoot, {
      gone: makeAssistant("gone", { status: "archived", statusBeforeArchive: "active" }),
      writer: makeAssistant("writer", { reports_to: "gone" }),
    });
    const result = orgChartCore({ leadsRoot });
    if (result.status !== 200) throw new Error(`unexpected ${result.status}`);
    expect(Object.keys(result.body.leads)).toEqual(["writer"]);
    expect(result.body.leads.writer.reports_to).toBeNull();
  });

  // @covers FR-01.71
  it("an empty store (schemaVersion only) is present with no assistants, not absent", () => {
    writeLeadwrightState(leadsRoot, { schemaVersion: 1 });
    expect(orgChartCore({ leadsRoot })).toEqual({ status: 200, body: { version: 1, po: "you", leads: {} } });
  });

  // @covers FR-01.71
  it("404s leadwright_absent when leadwright.json does not exist (the presence signal)", async () => {
    const res = await app().request("/api/external/org/org-chart");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "leadwright_absent" });
  });

  // @covers FR-01.71
  it("a leftover org-chart.json is ignored: without leadwright.json the route still reads absent", () => {
    writeFileSync(path.join(leadsRoot, "org-chart.json"), JSON.stringify({ version: 2, po: "x", leads: {} }));
    expect(orgChartCore({ leadsRoot })).toEqual({ status: 404, body: { error: "leadwright_absent" } });
  });

  // @covers FR-01.71
  it("502s leadwright_state_invalid on malformed JSON — never a half structure", async () => {
    writeLeadwrightState(leadsRoot, "{not json");
    const res = await app().request("/api/external/org/org-chart");
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("leadwright_state_invalid");
  });

  // @covers FR-01.71
  it("502s leadwright_state_invalid on a schema mismatch, naming where", async () => {
    writeLeadwrightState(leadsRoot, leadwrightStateDoc({ planner: makeAssistant("planner", { status: "paused" as never }) }));
    const res = await app().request("/api/external/org/org-chart");
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string; detail: string };
    expect(body.error).toBe("leadwright_state_invalid");
    expect(body.detail).toMatch(/^\/assistants\/planner\/status/);
  });

  // @covers FR-01.71
  it("502s leadwright_state_unsupported_version on a newer schemaVersion", async () => {
    writeLeadwrightState(leadsRoot, { schemaVersion: 7 });
    const res = await app().request("/api/external/org/org-chart");
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("leadwright_state_unsupported_version");
  });

  // @covers FR-01.71
  it("a UTF-8 BOM-prefixed leadwright.json is reported invalid, never mis-parsed", () => {
    writeLeadwrightState(leadsRoot, "﻿" + JSON.stringify(leadwrightStateDoc({ planner: makeAssistant("planner") })));
    expect(orgChartCore({ leadsRoot })).toMatchObject({ status: 502, body: { error: "leadwright_state_invalid" } });
  });

  // @covers FR-01.71
  it("403s symlink_forbidden for a symlinked leadwright.json (injected ELOOP open), never reading through it", () => {
    writeAssistants(leadsRoot, { planner: makeAssistant("planner") });
    const eloop = (() => {
      throw Object.assign(new Error("ELOOP"), { code: "ELOOP" });
    }) as unknown as typeof import("node:fs").openSync;
    expect(orgChartCore({ leadsRoot, openSync: eloop })).toEqual({ status: 403, body: { error: "symlink_forbidden" } });
  });
});
