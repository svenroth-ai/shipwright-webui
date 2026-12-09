/*
 * launch-spec-check.test.ts — Leadwright's launch answer must stay inside the
 * perimeter before anything starts (assistant-sessions WU 4A1). Runs on a
 * throwaway leads folder in the OS temp folder.
 */
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ASSISTANT, TASK_ID, makeLeadsFixture, specReply, writeRules, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { checkLaunchSpec } from "./launch-spec-check.js";

let fx: LeadsFixture;
beforeEach(() => {
  fx = makeLeadsFixture();
});
afterEach(() => fx.cleanup());

const expectation = () => ({ taskId: TASK_ID, claimedBy: ASSISTANT, leadsRoot: fx.leadsRoot });

describe("checkLaunchSpec", () => {
  // @covers FR-01.10
  it("accepts Leadwright's answer for this task and keeps only its values", async () => {
    const res = await checkLaunchSpec(specReply(fx), expectation());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.plan.assistant).toBe(ASSISTANT);
    expect(res.plan.tools).toContain("AskUserQuestion");
    expect(res.plan.allowedTools).toContain("Agent");
    expect(res.plan.extraArgs).toEqual(["--strict-mcp-config", "--setting-sources", "user"]);
    expect(res.plan.claudeOnlyEnv).toEqual({ LEADWRIGHT_ASSISTANT: ASSISTANT });
    expect(res.plan.env.LEADWRIGHT_NO_SESSION_HOOK).toBe("1");
  });

  // @covers FR-01.10
  it("refuses a settings file outside Leadwright's task settings folder", async () => {
    const outside = path.join(fx.root, "elsewhere.json");
    writeFileSync(outside, "{}");
    const res = await checkLaunchSpec(specReply(fx, { settingsPath: outside }), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(/outside Leadwright's task settings folder/);
  });

  // @covers FR-01.10
  it("refuses a settings folder that is not <leadsRoot>/.task-settings, even when the file sits inside it", async () => {
    const other = path.join(fx.root, "other-settings");
    mkdirSync(other);
    const file = path.join(other, "x.json");
    writeFileSync(file, "{}");
    const res = await checkLaunchSpec(specReply(fx, { settingsDir: other, settingsPath: file }), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(/not Leadwright's task settings folder/);
  });

  // @covers FR-01.10
  it("refuses a settings file that is a link pointing out of the folder", async () => {
    const target = path.join(fx.root, "target.json");
    writeFileSync(target, "{}");
    const link = path.join(fx.settingsDir, "linked.json");
    try {
      symlinkSync(target, link, "file");
    } catch {
      return; // no symlink privilege on this Windows account: the lstat rule is still pinned by the other cases
    }
    const res = await checkLaunchSpec(specReply(fx, { settingsPath: link }), expectation());
    expect(res).toMatchObject({ ok: false });
  });

  // @covers FR-01.10
  it.each([
    ["a working folder other than the assistant's own", { cwd: "OTHER" }, /working folder/],
    ["an environment variable outside the Leadwright session set", { env: { NODE_OPTIONS: "--require x" } }, /not a Leadwright session variable/],
    ["an extra command option", { extraArgs: ["--strict-mcp-config", "--setting-sources", "user", "--dangerously-skip-permissions"] }, /extraArgs/],
    ["a permission mode that skips every prompt", { permissionMode: "bypassPermissions" }, /permissionMode/],
    ["a tool name that is an option", { tools: ["Bash", "--restricted"] }, /not a tool name/],
    ["the PowerShell tool", { tools: ["Bash", "PowerShell"] }, /not a tool name a session may have/],
    ["a bare Bash rule", { allowedTools: ["Bash", "Read"] }, /bare 'Bash'/],
    ["a bare Write rule", { allowedTools: ["Bash(lwcli *)", "Write"] }, /bare 'Write'/],
    ["another shell rule", { allowedTools: ["Bash(git *)", "Read"] }, /the one shell rule is/],
    ["a rule for a tool contract version 2 does not use", { allowedTools: ["Bash(lwcli *)", "WebFetch(domain:example.org)"] }, /does not use/],
    ["a Write rule that is not on one folder", { allowedTools: ["Bash(lwcli *)", "Write(C:/x/*.md)"] }, /not a rule on one folder/],
    ["a Write rule with a wildcard in the folder", { allowedTools: ["Bash(lwcli *)", "Write(/tmp/*/**)"] }, /plain forward-slash path/],
    ["a Write rule that climbs out", { allowedTools: ["Bash(lwcli *)", "Write(/tmp/x/../etc/**)"] }, /not absolute or climbs/],
    ["a Write rule on another folder", { allowedTools: ["Bash(lwcli *)", "Write(/somewhere/else/**)"] }, /neither the assistant's working folder/],
    ["the shell rule without a shim", { shimPath: undefined }, /names no shimPath/],
    ["a shim outside the settings folder", { shimPath: "OUTSIDE" }, /\.lwcli file inside/],
    ["a first line that is not a skill call", { firstPromptLine: "please do X" }, /skill call/],
    ["a first line with a line break", { firstPromptLine: "/content:plan a\rb" }, /one line/],
    ["the assistant name in the shell-only env", { claudeOnlyEnv: { LEADWRIGHT_ASSISTANT: ASSISTANT, PATH: "x" } }, /claudeOnlyEnv/],
    ["another assistant than the claimer", { assistant: "writer", claudeOnlyEnv: { LEADWRIGHT_ASSISTANT: "writer" } }, /claimed by/],
    ["another task", { taskId: "other-task" }, /reply is for task/],
  ])("refuses %s", async (_n, override, problem) => {
    const patch: Record<string, unknown> = { ...override };
    if (patch.cwd === "OTHER") {
      const other = mkdtempSync(path.join(tmpdir(), "wu4a1-other-"));
      patch.cwd = other;
      try {
        const res = await checkLaunchSpec(specReply(fx, patch), expectation());
        expect(res).toMatchObject({ ok: false });
        if (!res.ok) expect(res.problem).toMatch(problem);
      } finally {
        rmSync(other, { recursive: true, force: true });
      }
      return;
    }
    if (patch.env !== undefined) patch.env = { ...(specReply(fx).env as Record<string, string>), ...(patch.env as Record<string, string>) };
    if (patch.shimPath === "OUTSIDE") {
      patch.shimPath = path.join(fx.root, "elsewhere.lwcli");
      writeFileSync(patch.shimPath as string, "#!/bin/sh\n");
    }
    const res = await checkLaunchSpec(specReply(fx, patch), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(problem);
  });

  // @covers FR-01.78
  it("accepts a wake launch with the version 2 perimeter: rules, a shim, and the pinned dontAsk mode", async () => {
    const res = await checkLaunchSpec(specReply(fx, { kind: "wake", permissionMode: "dontAsk" }), { ...expectation(), kind: "wake" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.plan.kind).toBe("wake");
    expect(res.plan.permissionMode).toBe("dontAsk");
    expect(res.plan.allowedTools).toContain("Bash(lwcli *)");
    expect(res.plan.shimPath).toBe(realpathSync(fx.shimPath));
  });

  // @covers FR-01.78
  it("admits a Write rule on one of the assistant's writeRoots, and no other folder", async () => {
    const root = path.join(fx.root, "docs-repo");
    mkdirSync(root);
    const rules = { allowedTools: ["Bash(lwcli *)", "Read", ...writeRules(fx.workDir), ...writeRules(root)] };
    expect(await checkLaunchSpec(specReply(fx, rules), expectation())).toMatchObject({ ok: false });
    expect(await checkLaunchSpec(specReply(fx, rules), { ...expectation(), writeRoots: [root] })).toMatchObject({ ok: true });
  });

  // @covers FR-01.78
  it("launches a task only as the kind its row has: a wake row never gets another kind's perimeter, and the reverse", async () => {
    const asTask = await checkLaunchSpec(specReply(fx, { kind: "task" }), { ...expectation(), kind: "wake" });
    expect(asTask).toMatchObject({ ok: false });
    if (!asTask.ok) expect(asTask.problem).toMatch(/is of kind 'wake'/);
    expect(await checkLaunchSpec(specReply(fx, { kind: "wake" }), { ...expectation(), kind: "task" })).toMatchObject({ ok: false });
    expect(await checkLaunchSpec(specReply(fx, { kind: "wake" }), expectation())).toMatchObject({ ok: true });
  });

  // @covers FR-01.10
  it("refuses an env whose task id or leads folder is not this task's", async () => {
    const base = specReply(fx).env as Record<string, string>;
    for (const env of [{ ...base, LEADWRIGHT_TASK_ID: "x" }, { ...base, LEADWRIGHT_LEADS_ROOT: fx.root }]) {
      expect(await checkLaunchSpec(specReply(fx, { env }), expectation())).toMatchObject({ ok: false });
    }
  });

  // @covers FR-01.10
  it("keeps a watched task's missing session-hook switch missing", async () => {
    const { LEADWRIGHT_NO_SESSION_HOOK: _drop, ...env } = specReply(fx).env as Record<string, string>;
    const res = await checkLaunchSpec(specReply(fx, { env }), expectation());
    expect(res.ok && res.plan.env.LEADWRIGHT_NO_SESSION_HOOK).toBe(undefined);
  });
});

describe("checkLaunchSpec: the optional mcpConfigPath", () => {
  const mcpFile = () => {
    const file = path.join(fx.settingsDir, "task-abc123.mcp.json");
    writeFileSync(file, "{}");
    return file;
  };

  // @covers FR-01.10
  it("keeps today's plan when the reply carries no mcpConfigPath", async () => {
    const res = await checkLaunchSpec(specReply(fx), expectation());
    expect(res.ok).toBe(true);
    if (res.ok) expect("mcpConfigPath" in res.plan).toBe(false);
  });

  // @covers FR-01.10
  it("accepts a regular file directly inside the task settings folder and keeps its real path", async () => {
    const file = mcpFile();
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: file }), expectation());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.plan.mcpConfigPath).toBe(realpathSync(file));
      expect(res.plan.extraArgs).toEqual(["--strict-mcp-config", "--setting-sources", "user"]);
    }
  });

  // @covers FR-01.10
  it("refuses a file outside the task settings folder", async () => {
    const outside = path.join(fx.root, "elsewhere.mcp.json");
    writeFileSync(outside, "{}");
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: outside }), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(/mcpConfigPath .* outside Leadwright's task settings folder/);
  });

  // @covers FR-01.10
  it("refuses a file in a sub-folder of the task settings folder", async () => {
    mkdirSync(path.join(fx.settingsDir, "sub"));
    const nested = path.join(fx.settingsDir, "sub", "x.mcp.json");
    writeFileSync(nested, "{}");
    expect(await checkLaunchSpec(specReply(fx, { mcpConfigPath: nested }), expectation())).toMatchObject({ ok: false });
  });

  // @covers FR-01.10
  it.each([
    ["a folder", (fx0: LeadsFixture) => fx0.settingsDir, /not a regular file/],
    ["a missing file", (fx0: LeadsFixture) => path.join(fx0.settingsDir, "missing.mcp.json"), /does not exist/],
      ])("refuses an mcpConfigPath that is %s", async (_n, make, problem) => {
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: make(fx) }), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(problem);
  });

  // @covers FR-01.10
  it("refuses a link, also one that points at a real file inside the folder", async () => {
    const real = mcpFile();
    const link = path.join(fx.settingsDir, "linked.mcp.json");
    try {
      symlinkSync(real, link, "file");
    } catch {
      return; // no symlink privilege on this Windows account: the lstat rule is the same one settingsPath uses
    }
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: link }), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(/not a regular file/);
  });

  // @covers FR-01.10
  it.each([[42], [null], [["a"]], [{}], [true], [""], ["a\nb"]])("refuses a value that is not a plain one-line string: %j", async (value) => {
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: value }), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(/mcpConfigPath is not a plain one-line string/);
  });

  // @covers FR-01.10
  it("accepts an in-folder file without keeping anything of its content in the plan", async () => {
    const file = path.join(fx.settingsDir, "task-abc123.mcp.json");
    writeFileSync(file, '{"token":"SENTINEL-CONTENT"}');
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: file }), expectation());
    expect(res.ok).toBe(true);
    expect(JSON.stringify(res)).not.toContain("SENTINEL-CONTENT");
  });
  // @covers FR-01.10
  it("refuses a file that has a second name (hard link) and accepts the same file with one name", async () => {
    const file = mcpFile();
    expect(await checkLaunchSpec(specReply(fx, { mcpConfigPath: file }), expectation())).toMatchObject({ ok: true });
    const second = path.join(fx.settingsDir, "second-name.mcp.json");
    try {
      linkSync(file, second);
    } catch {
      return; // the platform or folder cannot make a hard link: the injected-lstat case below pins the rule
    }
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: second }), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(/mcpConfigPath .* more than one name/);
  });

  // @covers FR-01.10
  it("refuses a link and a file with more than one name, decided from what lstat reports (same on every platform)", async () => {
    const file = mcpFile();
    const fake = (extra: { isSymbolicLink?: boolean; nlink?: number }) => async (p: string) => {
      const real = await lstat(p);
      if (p !== file) return real;
      return { isFile: () => real.isFile(), isDirectory: () => real.isDirectory(), isSymbolicLink: () => extra.isSymbolicLink ?? false, nlink: extra.nlink ?? real.nlink };
    };
    const linked = await checkLaunchSpec(specReply(fx, { mcpConfigPath: file }), expectation(), { lstat: fake({ isSymbolicLink: true }) });
    expect(linked).toMatchObject({ ok: false });
    if (!linked.ok) expect(linked.problem).toMatch(/not a regular file/);
    const twice = await checkLaunchSpec(specReply(fx, { mcpConfigPath: file }), expectation(), { lstat: fake({ nlink: 2 }) });
    expect(twice).toMatchObject({ ok: false });
    if (!twice.ok) expect(twice.problem).toMatch(/more than one name/);
    // settingsPath and shimPath keep today's checks: a second name on them is not refused.
    const settingsTwice = await checkLaunchSpec(specReply(fx), expectation(), { lstat: async (p: string) => { const r = await lstat(p); return { isFile: () => r.isFile(), isDirectory: () => r.isDirectory(), isSymbolicLink: () => r.isSymbolicLink(), nlink: p === fx.settingsPath ? 2 : r.nlink }; } });
    expect(settingsTwice).toMatchObject({ ok: true });
  });

  // @covers FR-01.10
  it("refuses a relative path as such, whatever file of that name the server's own folder holds", async () => {
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: "task.mcp.json" }), expectation());
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.problem).toMatch(/not an absolute path/);
  });
  // @covers FR-01.10
  it("never names the file's content in a refusal", async () => {
    const file = path.join(fx.root, "secret.mcp.json");
    writeFileSync(file, '{"token":"SENTINEL-CONTENT"}');
    const res = await checkLaunchSpec(specReply(fx, { mcpConfigPath: file }), expectation());
    expect(JSON.stringify(res)).not.toContain("SENTINEL-CONTENT");
  });
});
