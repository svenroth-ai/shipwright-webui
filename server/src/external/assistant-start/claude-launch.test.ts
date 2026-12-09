/*
 * claude-launch.test.ts — the Claude Code process of an assistant task
 * (assistant-sessions WU 4A1): argv from the checked launch spec, the session
 * env, and no shell between the task text and Claude Code.
 */
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
// node-pty's own Windows command-line builder: what a Windows pty really runs.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import { argsToCommandLine } from "@lydell/node-pty/windowsPtyAgent.js";

import { ASSISTANT, SESSION_UUID, TASK_ID, makeLeadsFixture, specReply, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { assertArgvSurvivesWindows, claudeArgv, claudeEnv, resolveClaudeExecutable, sessionName } from "./claude-launch.js";
import { parseWindowsCommandLine } from "./windows-command-line.test-fixtures.js";
import { checkLaunchSpec, type LaunchPlan } from "./launch-spec-check.js";

let fx: LeadsFixture;
let plan: LaunchPlan;
beforeEach(async () => {
  fx = makeLeadsFixture();
  const res = await checkLaunchSpec(specReply(fx), { taskId: TASK_ID, claimedBy: ASSISTANT, leadsRoot: fx.leadsRoot });
  if (!res.ok) throw new Error(res.problem);
  plan = res.plan;
});
afterEach(() => fx.cleanup());

const flagValue = (argv: string[], flag: string) => argv[argv.indexOf(flag) + 1];

describe("claudeArgv", () => {
  // @covers FR-01.10
  it("carries the tool list, the allow rules one per argument, the pinned mode, strict tool servers and the settings file, never --restricted", () => {
    const argv = claudeArgv(plan, SESSION_UUID, "Weekly plan");
    expect(flagValue(argv, "--tools")).toBe(plan.tools.join(","));
    // Contract version 2: a rule holds a space (`Bash(lwcli *)`) and a folder may hold a comma, so no comma-joined list.
    const at = argv.indexOf("--allowedTools");
    expect(argv.slice(at + 1, at + 1 + plan.allowedTools.length)).toEqual(plan.allowedTools);
    expect(argv[at + 1 + plan.allowedTools.length]).toBe("--strict-mcp-config");
    expect(argv).toContain("Bash(lwcli *)");
    expect(flagValue(argv, "--permission-mode")).toBe("default");
    expect(flagValue(argv, "--settings")).toBe(plan.settingsPath);
    expect(flagValue(argv, "--session-id")).toBe(SESSION_UUID);
    expect(flagValue(argv, "--setting-sources")).toBe("user");
    expect(flagValue(argv, "--plugin-dir")).toBe(plan.pluginDirs[0]);
    expect(argv).toContain("--strict-mcp-config");
    expect(argv).not.toContain("--restricted");
    expect(argv).not.toContain("dontAsk");
    // The prompt comes before every variadic option, as in the command the spike ran.
    expect(argv.indexOf(plan.firstPromptLine)).toBeLessThan(argv.indexOf("--tools"));
  });

  // @covers FR-01.10
  it("is byte-identical to today without an mcpConfigPath: the plugin folders are the last arguments", () => {
    const argv = claudeArgv(plan, SESSION_UUID, "Weekly plan");
    expect(argv).not.toContain("--mcp-config");
    expect(argv.slice(-2)).toEqual(["--plugin-dir", plan.pluginDirs[0]]);
  });

  // @covers FR-01.10
  it("appends --mcp-config <path> after every existing flag, keeps --strict-mcp-config, and survives a Windows command line", () => {
    const withMcp = { ...plan, mcpConfigPath: path.join(fx.settingsDir, "some dir", "task.mcp.json") };
    const argv = claudeArgv(withMcp, SESSION_UUID, "Weekly plan");
    expect(argv.slice(-2)).toEqual(["--mcp-config", withMcp.mcpConfigPath]);
    expect(argv.slice(0, -2)).toEqual(claudeArgv(plan, SESSION_UUID, "Weekly plan"));
    expect(argv.filter((a) => a === "--strict-mcp-config")).toHaveLength(1);
    expect(claudeArgv(withMcp, SESSION_UUID, "Weekly plan", "resume").slice(-2)).toEqual(["--mcp-config", withMcp.mcpConfigPath]);
    expect(parseWindowsCommandLine(argsToCommandLine("claude.exe", argv)).slice(1)).toEqual(argv);
  });

  // @covers FR-01.78
  it("passes on the permission mode Leadwright pinned for the launch, and a rule with a space or a comma survives a Windows command line", () => {
    const rule = "Write(C:/Users/some one/a,b/**)";
    const argv = claudeArgv({ ...plan, permissionMode: "dontAsk", allowedTools: ["Bash(lwcli *)", rule] }, SESSION_UUID, "Weekly plan");
    expect(flagValue(argv, "--permission-mode")).toBe("dontAsk");
    const roundTrip = parseWindowsCommandLine(argsToCommandLine("claude.exe", argv)).slice(1);
    expect(roundTrip).toEqual(argv);
    expect(roundTrip).toContain(rule);
  });

  // @covers FR-01.10
  it("hands a task text with % & | ^ \" < > to Claude Code unchanged through a Windows pty's command line", () => {
    const text = `/content:content-plan 100% A & B | C ^ D "quoted" <in> >out \\share\\ end\\`;
    const argv = claudeArgv({ ...plan, firstPromptLine: text }, SESSION_UUID, `Title "x" & %PATH%`);
    const roundTrip = parseWindowsCommandLine(argsToCommandLine("claude.exe", argv)).slice(1);
    expect(roundTrip).toEqual(argv);
    expect(roundTrip[4]).toBe(text);
  });

  // @covers FR-01.10
  it("a title cannot split into extra options (node-pty leaves a quoted-looking argument unquoted)", () => {
    const name = sessionName(`"x --dangerously-skip-permissions y"`);
    expect(name.startsWith('"')).toBe(false);
    const argv = claudeArgv(plan, SESSION_UUID, `"x --dangerously-skip-permissions y"`);
    const roundTrip = parseWindowsCommandLine(argsToCommandLine("claude.exe", argv)).slice(1);
    expect(roundTrip).toEqual(argv);
    expect(roundTrip).not.toContain("--dangerously-skip-permissions");
    expect(sessionName("--resume abc")).toBe("resume abc");
    expect(sessionName("- --dangerously-skip-permissions")).toBe("dangerously-skip-permissions");
    expect(() => assertArgvSurvivesWindows(['"a b"'])).toThrow();
  });

  // @covers FR-01.10
  it("refuses a session id that is not a UUID", () => {
    expect(() => claudeArgv(plan, "not-a-uuid --x", "t")).toThrow(/UUID/);
  });
});

describe("claudeEnv", () => {
  // @covers FR-01.10
  it("sets the Leadwright session variables and the assistant name, and removes the leads-route secret", () => {
    const env = claudeEnv(plan);
    expect(env.LEADWRIGHT_CLI).toBe(path.join(fx.lwRoot, "bin", "leadwright.mjs"));
    expect(env.LEADWRIGHT_NO_SESSION_HOOK).toBe("1");
    expect(env.LEADWRIGHT_TASK_ID).toBe(TASK_ID);
    expect(env.LEADWRIGHT_ASSISTANT).toBe(ASSISTANT);
    expect(Object.hasOwn(env, "SHIPWRIGHT_LEADS_ROUTE_SECRET")).toBe(true);
    expect(env.SHIPWRIGHT_LEADS_ROUTE_SECRET).toBeUndefined();
    expect(Object.keys(env).some((k) => /SECRET|TOKEN/.test(k) && env[k] !== undefined)).toBe(false);
  });

  // @covers FR-01.10
  it("removes every credential-shaped server variable but keeps Claude Code's own login", () => {
    const env = claudeEnv(plan, { GITHUB_TOKEN: "g", AWS_SECRET_ACCESS_KEY: "a", OPENAI_API_KEY: "o", DB_PASSWORD: "p", ANTHROPIC_API_KEY: "k", PATH: "/bin" });
    for (const k of ["GITHUB_TOKEN", "AWS_SECRET_ACCESS_KEY", "OPENAI_API_KEY", "DB_PASSWORD"]) {
      expect(Object.hasOwn(env, k)).toBe(true);
      expect(env[k]).toBeUndefined();
    }
    expect(Object.hasOwn(env, "ANTHROPIC_API_KEY")).toBe(false);
    expect(Object.hasOwn(env, "PATH")).toBe(false);
  });

  // @covers FR-01.10
  it("points the session's own CLI calls at the checked daemon config by an absolute path, or at none", () => {
    expect(claudeEnv(plan, { LEADWRIGHT_DAEMON_CONFIG: "rel/cfg.json" }, "C:/leads/daemon-config.json").LEADWRIGHT_DAEMON_CONFIG).toBe("C:/leads/daemon-config.json");
    const none = claudeEnv(plan, { LEADWRIGHT_DAEMON_CONFIG: "rel/cfg.json" }, null);
    expect(Object.hasOwn(none, "LEADWRIGHT_DAEMON_CONFIG")).toBe(true);
    expect(none.LEADWRIGHT_DAEMON_CONFIG).toBeUndefined();
  });

  // @covers FR-01.10
  it("a watched task's session gets no session-hook switch, not even an inherited one", () => {
    const { LEADWRIGHT_NO_SESSION_HOOK: _drop, ...rest } = plan.env;
    const env = claudeEnv({ ...plan, env: rest });
    expect(Object.hasOwn(env, "LEADWRIGHT_NO_SESSION_HOOK")).toBe(true);
    expect(env.LEADWRIGHT_NO_SESSION_HOOK).toBeUndefined();
  });
});

describe("resolveClaudeExecutable", () => {
  const deps = (file: string | null, platform: string) => ({
    platform,
    env: file === null ? {} : { SHIPWRIGHT_CLAUDE_BIN: file },
    existsSync: () => file !== null,
    spawnSync: (() => ({ stdout: "", error: new Error("no where") })) as never,
  });

  // @covers FR-01.10
  it("runs only claude.exe on Windows, never a .cmd shim that would hand the argv to cmd.exe", () => {
    expect(resolveClaudeExecutable(deps("C:\\bin\\claude.exe", "win32"))).toEqual({ ok: true, file: "C:\\bin\\claude.exe" });
    expect(resolveClaudeExecutable(deps("C:\\npm\\claude.cmd", "win32"))).toMatchObject({ ok: false });
    expect(resolveClaudeExecutable(deps("/usr/local/bin/claude", "linux"))).toEqual({ ok: true, file: "/usr/local/bin/claude" });
  });
});
