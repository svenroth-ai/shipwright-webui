/*
 * leadwright-cli-env.test.ts — the CLI must write the leads folder the WebUI
 * reads and read the task list the WebUI keeps, and a success reply must be
 * for the command asked (assistant-sessions WU 4A1, carried over from WU B2).
 * Every file read is injected: nothing touches a real leads folder.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";

import { leadwrightCliHttp, runLeadwrightCli } from "./leadwright-cli-client.js";
import { checkLeadwrightConfigAgreement, leadwrightChildEnv, samePlace } from "./leadwright-cli-env.js";
import { CHECKOUT, scriptedSpawn } from "./leadwright-cli-client.test-fixtures.js";

const LEADS = path.resolve("/webui-leads");
const HOME = path.resolve("/home");
const TASKS = path.join(HOME, ".shipwright-webui", "sdk-sessions.json");

function deps(files: Record<string, string>) {
  return {
    homedir: () => HOME,
    platform: "win32" as const,
    existsSync: (p: string) => Object.hasOwn(files, path.resolve(p)),
    readFileSync: (p: string) => {
      const hit = files[path.resolve(p)];
      if (hit === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return hit;
    },
  };
}

const check = (env: NodeJS.ProcessEnv, files: Record<string, string>, sdkSessionsPath?: string) =>
  checkLeadwrightConfigAgreement({ checkoutRoot: CHECKOUT, leadsRoot: LEADS, childEnv: env, sdkSessionsPath }, deps(files));

describe("checkLeadwrightConfigAgreement", () => {
  // @covers FR-01.71
  it("no config: the CLI uses the leads folder it is given and the default task list", () => {
    expect(check({}, {}, TASKS)).toEqual({ ok: true, configPath: null });
    expect(check({}, {}, path.resolve("/data/sdk-sessions.json"))).toMatchObject({ ok: false });
  });

  // @covers FR-01.71
  it("a config in the leads folder naming another leads folder is refused; the same folder in another case is accepted on Windows", () => {
    const cfg = path.join(LEADS, "daemon-config.json");
    expect(check({}, { [cfg]: JSON.stringify({ leadsRoot: path.resolve("/other") }) })).toMatchObject({ ok: false });
    expect(check({}, { [cfg]: `\uFEFF${JSON.stringify({ leadsRoot: LEADS.toUpperCase() })}` })).toEqual({ ok: true, configPath: cfg });
  });

  // @covers FR-01.71
  it("LEADWRIGHT_DAEMON_CONFIG is followed as the CLI follows it, relative to the checkout", () => {
    const rel = "cfg/daemon.json";
    const files = { [path.resolve(CHECKOUT, rel)]: JSON.stringify({ leadsRoot: path.resolve("/other") }) };
    expect(check({ LEADWRIGHT_DAEMON_CONFIG: rel }, files)).toMatchObject({ ok: false });
    expect(check({ LEADWRIGHT_DAEMON_CONFIG: "  " }, files)).toMatchObject({ ok: true });
  });

  // @covers FR-01.71
  it("an unreadable config, or a task list the config moves elsewhere, is refused", () => {
    const cfg = path.join(LEADS, "daemon-config.json");
    expect(check({}, { [cfg]: "{not json" })).toMatchObject({ ok: false });
    const moved = { [cfg]: JSON.stringify({ sdkSessionsPath: path.resolve("/elsewhere.json") }) };
    expect(check({}, moved, TASKS)).toMatchObject({ ok: false });
    expect(check({}, { [cfg]: JSON.stringify({ sdkSessionsPath: TASKS }) }, TASKS)).toMatchObject({ ok: true });
  });

  // @covers FR-01.71
  it("samePlace compares case-insensitively only on Windows", () => {
    expect(samePlace("/A/b", "/a/B", "win32")).toBe(true);
    expect(samePlace("/A/b", "/a/B", "linux")).toBe(false);
  });
});

describe("runLeadwrightCli with the WebUI's leads folder", () => {
  // @covers FR-01.71
  it("refuses before the CLI runs when the config disagrees, answering 409", async () => {
    const { spawn, calls } = scriptedSpawn([]);
    const cfg = path.join(LEADS, "daemon-config.json");
    const outcome = await runLeadwrightCli(CHECKOUT, ["state", "update", "planner"], {
      spawn: spawn as never,
      leadsRoot: LEADS,
      configDeps: deps({ [cfg]: JSON.stringify({ leadsRoot: path.resolve("/other") }) }),
    });
    expect(outcome.kind).toBe("config_mismatch");
    expect(calls).toHaveLength(0);
    expect(leadwrightCliHttp(outcome)).toEqual({ status: 409, body: { error: "leadwright_config_mismatch" } });
  });

  // @covers FR-01.71
  it("a success reply for another command is an unknown outcome, never success", async () => {
    const { spawn } = scriptedSpawn([{ stdout: { contractVersion: 2, ok: true, command: "state get" }, code: 0 }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["task-launch-spec", "t1", "--webui-checkout", "C:/w"], { spawn: spawn as never });
    expect(outcome).toMatchObject({ kind: "transport_failed", outcomeUnknown: true });
  });

  // @covers FR-01.71
  it("a success reply for the command asked passes", async () => {
    const { spawn } = scriptedSpawn([{ stdout: { contractVersion: 2, ok: true, command: "task-launch-spec" }, code: 0 }]);
    const outcome = await runLeadwrightCli(CHECKOUT, ["task-launch-spec", "t1", "--webui-checkout", "C:/w"], { spawn: spawn as never });
    expect(outcome.kind).toBe("ok");
  });
});


it("passes the same resolved root across a changed CLI working directory", () => {
  const resolved = path.resolve("isolated-leads");
  expect(leadwrightChildEnv({ leadsRoot: resolved }, { SHIPWRIGHT_LEADS_ROOT: "./isolated-leads" })).toMatchObject({ LEADWRIGHT_LEADS_ROOT: resolved, SHIPWRIGHT_LEADS_ROOT: resolved });
});
