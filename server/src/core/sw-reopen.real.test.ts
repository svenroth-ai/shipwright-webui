/*
 * Re-opening against the real Shipwright 2.0 core, in a throwaway repository: the start the WebUI sends creates a
 * change that names the delivered one, and the core's refusal of an undelivered one creates nothing. Runs only where
 * SHIPWRIGHT_SW_CORE names a checkout of the core (read only: its sw.py and tools are copied).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSwContinue } from "../external/sw-start/continue-change.js";
import { startSwChange } from "./sw-start.js";
import { createSwStatusReader, runSwStatus } from "./sw-status-reader.js";

const CORE = process.env.SHIPWRIGHT_SW_CORE;
const FIXTURE = fileURLToPath(new URL("../test/fixtures/sw-fixture.py", import.meta.url));

describe.skipIf(!CORE)("re-opening with the real core", () => {
  const root = mkdtempSync(path.join(tmpdir(), "sw-reopen-real-"));
  const project = path.join(root, "fx", "project");
  const python = process.platform === "win32" ? "python" : "python3";
  const deps = { startRun: async () => ({ error: null }), statusReader: createSwStatusReader({ run: (cwd) => runSwStatus(cwd) }) };
  const flow = createSwContinue({
    dataDir: path.join(root, "data"), startRun: deps.startRun,
    adder: { add: () => undefined }, refresher: { refresh: async () => undefined },
    changes: { expire: () => undefined, replace: () => undefined },
  });
  const run = (command: string, args: string[], cwd: string) => {
    const result = spawnSync(command, args, { cwd, encoding: "utf-8" });
    expect(result.status, result.stderr + result.stdout).toBe(0);
  };
  const request = (title: string, reopens?: string) =>
    ({ title, description: "", client: "claude" as const, mode: "guided" as const, ...(reopens ? { reopens } : {}) });

  beforeAll(async () => {
    run(python, [FIXTURE, path.join(root, "fx"), CORE!], root);
    await startSwChange(project, path.join(root, "runs"), "first", request("first"), deps);
    // Its record lands on main, which is what makes a change delivered.
    run("git", ["push", "-q", "origin", "change/first:main"], project);
    run("git", ["fetch", "-q", "origin"], project);
  }, 180_000);
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

  it("starts a change that names the delivered one", async () => {
    await startSwChange(project, path.join(root, "runs"), "again", request("again", "first"), deps);
    expect(await flow.readChange(project, "again")).toMatchObject({ id: "again", reopens: "first", intent: "again" });
  }, 180_000);

  it("refuses an undelivered one with its reason and creates nothing", async () => {
    await expect(startSwChange(project, path.join(root, "runs"), "third", request("third", "again"), deps))
      .rejects.toThrow("Change again was not found among the project's delivered changes");
    expect(existsSync(path.join(project, ".worktrees", "third"))).toBe(false);
  }, 180_000);
});
