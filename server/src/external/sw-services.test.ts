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
import { createInboxRouter } from "./inbox/routes.js";
import { getScenarioFacts } from "./mission-context/facts.js";
import { resolveMissionContext } from "../core/mission-context/resolver.js";
import { applyMasterRunBranch } from "./launch/master-run-branch.js";
import { completionCheckProject } from "../core/sw-board.js";
import { withoutSwTriage } from "../routes/reminder-sw-filter.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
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
        ? createComplianceRouter({ getProjectById, readCompliance: reader, swDocuments: { read: async () => '{"gradeable": false}' } })
        : createRunConfigRouter({ getProjectById, readRunConfig: reader });
    const res = await app.request(`/api/external/projects/p/${route}`);
    expect(await res.json()).toEqual({ status: "missing" });
    expect(reader).toHaveBeenCalledTimes(calls);
  });

  // @covers FR-01.01
  it("reports no design gate for a 2.0 project, even with a paused loop on disk", async () => {
    const reader = vi.fn(async () => ({ status: "missing" as const }));
    const app = new Hono();
    writeFileSync(
      path.join(dir, ".shipwright", "run_loop_state.json"),
      JSON.stringify({ status: "paused_human_gate", currentPhaseTaskId: "ptk" }),
    );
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
    const meta = (id: string) =>
      versions[id] ? { id, path: dir, settings: { shipwrightVersion: versions[id] } } : undefined;
    const app = triageApp({ getProjectById: meta, getAllProjects: () => [] });
    app.all("/api/triage/*", (c) => c.json({ legacy: true }));
    const body = async (url: string, method = "GET") => {
      const res = await app.request(url, { method });
      return [res.status, await res.json()];
    };
    const [status, list] = await body("/api/triage/sw");
    expect(status).toBe(200);
    expect(list).toMatchObject({ origin: { write: { available: false } } });
    for (const action of ["promote", "dismiss", "snooze", "amend"]) {
      expect((await body(`/api/triage/sw/${action}`, "POST"))[0]).toBe(409);
    }
    expect(await body("/api/triage/old")).toEqual([200, { legacy: true }]);
    expect(await body("/api/triage/old/promote", "POST")).toEqual([200, { legacy: true }]);
    expect(await body("/api/triage/counts")).toEqual([200, { legacy: true }]);
  });

  // @covers FR-01.01
  it("runs no Codex completion check for a 2.0 project", () => {
    expect(completionCheckProject(project("2.0"))).toBeUndefined();
    expect(completionCheckProject(project("1.0"))).toEqual({ path: dir });
    expect(completionCheckProject({ ...project(), synthesized: true })).toBeUndefined();
    expect(completionCheckProject(undefined)).toBeUndefined();
  });

  // @covers FR-01.01
  it("says the intent report does not apply, without reading it", async () => {
    const reader = vi.fn();
    const app = createComplianceRouter({ getProjectById: () => project("2.0"), readIntentReport: reader });
    const res = await app.request("/api/external/projects/p/intent-report");
    expect(await res.json()).toEqual({ status: "not_applicable" });
    expect(reader).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("keeps the Mission tab facts of a 2.0 project without reading its run config", async () => {
    const reader = vi.fn(async () => ({ status: "missing" as const }));
    const facts = await getScenarioFacts(project("2.0"), { title: "campaign: x" } as ExternalTask, {
      readRunConfig: reader,
    });
    expect(facts.runConfigStatus).not.toBe("missing");
    expect(facts.hasCampaignRecord).toBe(false);
    expect(reader).not.toHaveBeenCalled();
  });

  // @covers FR-01.04
  it("passes the project version from the inbox route to the phase gate", async () => {
    writeFileSync(
      path.join(dir, ".shipwright", "run_loop_state.json"),
      JSON.stringify({ status: "paused_human_gate", currentPhaseTaskId: "ptk" }),
    );
    const task = {
      taskId: "t", projectId: "p", cwd: dir, state: "idle", phaseTaskId: "ptk", title: "T", sessionUuid: "u",
      inbox: { pendingToolUseIds: [], dismissedToolUseIds: [] },
    };
    const gates = async (version: "1.0" | "2.0") => {
      const app = createInboxRouter({
        store: { list: () => [task], persist: async () => {} } as unknown as SdkSessionsStore,
        watcher: { findByUuid: async () => null } as never,
        ptyManager: { get: () => undefined, peekTerminalText: () => null } as never,
        getProjectById: () => project(version),
      });
      const body = (await (await app.request("/api/external/inbox")).json()) as { items: { kind: string }[] };
      return body.items.filter((i) => i.kind === "phase_gate").length;
    };
    expect(await gates("1.0")).toBe(1);
    expect(await gates("2.0")).toBe(0);
  });

  // @covers FR-01.30
  it("reports no parked triage rows of a 2.0 project, but keeps its reminders", async () => {
    const read = vi.fn(async () => ({
      kind: "ok" as const,
      view: { items: [{ kind: "triage" }, { kind: "reminder" }], triageError: "x" },
    }));
    const run = (version: "1.0" | "2.0") =>
      withoutSwTriage({ getAll: () => [project(version)] }, read as never)(dir);
    expect(await run("2.0")).toMatchObject({ view: { items: [{ kind: "reminder" }], triageError: null } });
    expect(await run("1.0")).toMatchObject({ view: { triageError: "x" } });
  });

  // @covers FR-01.01
  it("resolves no iterate for a 2.0 project, although a stored association names one", async () => {
    const req = {
      taskId: "t", sessionUuid: "u", projectId: "p", projectRoot: dir, transcript: "",
      actions: null, runConfigStatus: "invalid" as const, campaignSlug: null, hasCampaignRecord: false,
      pipeline: null, campaign: null, phaseTaskId: null, taskRunId: null,
      association: { runId: "iterate-2026-01-01-x", source: "iterate_active_pointer" as const },
    };
    // A live pointer that does not validate: read, it says so; with the files off it is not opened.
    mkdirSync(path.join(dir, ".shipwright", "iterate_active"), { recursive: true });
    const uuid = "11111111-2222-4333-8444-555555555555";
    writeFileSync(path.join(dir, ".shipwright", "iterate_active", `${uuid}.json`), "not json");
    req.sessionUuid = uuid;
    const off = await resolveMissionContext({ ...req, runFilesOff: true } as never);
    expect(off.context.scenario).not.toBe("iterate");
    expect(off.associateRunId).toBeNull();
    const on = await resolveMissionContext(req as never);
    expect(JSON.stringify(on.context)).not.toEqual(JSON.stringify(off.context));
    expect(JSON.stringify(on.context)).toContain("could not be verified");
    expect(JSON.stringify(off.context)).not.toContain("could not be verified");
  });

  // @covers FR-01.01
  it("builds no master run for a 2.0 project and does not read its run config", async () => {
    const reader = vi.fn(async () => ({ status: "missing" as const }));
    const launch = (version: "1.0" | "2.0") =>
      applyMasterRunBranch({
        task: { projectId: "p", sessionUuid: "u", cwd: dir, pluginDirs: [] } as unknown as ExternalTask,
        parsed: { masterRun: true } as never,
        effectivelyFreshStart: true,
        getProjectById: () => project(version),
        runConfigReader: reader,
      });
    expect(await launch("2.0")).toMatchObject({ error: { error: "master_launch_no_run_config" } });
    expect(reader).not.toHaveBeenCalled();
    await launch("1.0");
    expect(reader).toHaveBeenCalledTimes(1);
  });
});
