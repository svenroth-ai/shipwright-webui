/*
 * A project set to Shipwright 2.0 reads no 1.0 file: each legacy reader route
 * answers with its existing empty state, and triage writes are refused.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SdkSessionsStore } from "../core/sdk-sessions-store.js";
import { triageApp } from "../routes/triage-sw-gate.js";
import { createComplianceRouter } from "./compliance/routes.js";
import { registerDesignGate } from "./design-review/gate.js";
import { appendPhaseGates } from "./inbox/_phase-gate.js";
import { createRunConfigRouter } from "./run-config/routes.js";
import type { AggregatedEntry } from "./inbox/_types.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sw-services-"));
  mkdirSync(path.join(dir, ".shipwright"), { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const project = (version?: "1.0" | "2.0") => ({
  id: "p",
  name: "Project",
  path: dir,
  settings: version ? { shipwrightVersion: version } : undefined,
});

describe("legacy readers follow the project version", () => {
  // @covers FR-01.01
  it.each([
    ["run-config", "2.0", 0],
    ["run-config", "1.0", 1],
    ["compliance", "2.0", 0],
    ["compliance", undefined, 1],
  ] as const)("%s of a %s project calls its reader %i time(s)", async (route, version, calls) => {
    const reader = vi.fn(async () => ({ status: "missing" as const }));
    const getProjectById = () => project(version);
    const app =
      route === "compliance"
        ? createComplianceRouter({ getProjectById, readCompliance: reader })
        : createRunConfigRouter({ getProjectById, readRunConfig: reader });
    const res = await app.request(`/api/external/projects/p/${route}`);
    expect(await res.json()).toEqual({ status: "missing" });
    expect(reader).toHaveBeenCalledTimes(calls);
  });

  // @covers FR-01.01
  it("reports no design gate for a 2.0 project, even with a paused loop on disk", async () => {
    const reader = vi.fn(async () => ({ status: "missing" as const }));
    const app = new Hono();
    registerDesignGate(app, { getProjectById: () => project("2.0"), readRunConfig: reader });
    const res = await app.request("/api/external/projects/p/design-gate");
    expect(await res.json()).toMatchObject({ active: false });
    expect(reader).not.toHaveBeenCalled();
  });

  // @covers FR-01.04
  it("raises no phase gate for a 2.0 project", async () => {
    writeFileSync(
      path.join(dir, ".shipwright", "run_loop_state.json"),
      JSON.stringify({ status: "paused_human_gate", currentPhaseTaskId: "ptk" }),
    );
    const store = {
      list: () => [{ taskId: "t", projectId: "p", cwd: dir, state: "idle", phaseTaskId: "ptk", title: "T", sessionUuid: "u" }],
    } as unknown as SdkSessionsStore;
    const read = async () => ({ status: "missing" as const });
    const gates = async (skip: boolean) => {
      const entries: AggregatedEntry[] = [];
      await appendPhaseGates(entries, { store, readRunConfig: read, skipProject: () => skip });
      return entries.length;
    };
    expect(await gates(false)).toBe(1);
    expect(await gates(true)).toBe(0);
  });

  // @covers FR-01.30
  it("lists no triage rows and refuses triage writes for a 2.0 project", async () => {
    const versions: Record<string, "1.0" | "2.0"> = { old: "1.0", sw: "2.0" };
    const app = triageApp((id) => (versions[id] ? { settings: { shipwrightVersion: versions[id] } } : undefined));
    app.all("/api/triage/*", (c) => c.json({ legacy: true }));
    const body = async (url: string, method = "GET") => {
      const res = await app.request(url, { method });
      return [res.status, await res.json()];
    };
    expect(await body("/api/triage/sw")).toEqual([200, { items: [] }]);
    for (const action of ["promote", "dismiss", "snooze", "amend"]) {
      expect((await body(`/api/triage/sw/${action}`, "POST"))[0]).toBe(409);
    }
    expect(await body("/api/triage/old")).toEqual([200, { legacy: true }]);
    expect(await body("/api/triage/old/promote", "POST")).toEqual([200, { legacy: true }]);
    expect(await body("/api/triage/counts")).toEqual([200, { legacy: true }]);
  });
});
