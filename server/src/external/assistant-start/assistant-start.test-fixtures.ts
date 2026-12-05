/*
 * assistant-start.test-fixtures.ts — a throwaway leads folder in the OS temp
 * folder (never the real ~/.claude/leads) and a `task-launch-spec` reply as
 * Leadwright origin/main 4a927cc (unit 2B, CLI contract version 2) prints it
 * for that folder: permission rules in `allowedTools`, a `shimPath`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const TASK_ID = "7d4c0e6a-1111-4222-8333-944455556666";
export const SESSION_UUID = "0f9c2a5e-aaaa-4bbb-8ccc-dddddddddddd";
export const ASSISTANT = "planner";

export interface LeadsFixture {
  root: string;
  leadsRoot: string;
  workDir: string;
  settingsDir: string;
  settingsPath: string;
  /** The launch's `lwcli` shim (a regular `.lwcli` file inside the settings folder). */
  shimPath: string;
  pluginDir: string;
  /** Absolute on every platform (a bare `C:/...` is relative on POSIX). */
  lwRoot: string;
  webuiRoot: string;
  sdkSessionsPath: string;
  claudeExe: string;
  cleanup(): void;
}

export function makeLeadsFixture(): LeadsFixture {
  const root = mkdtempSync(path.join(tmpdir(), "wu4a1-"));
  const leadsRoot = path.join(root, "leads");
  const workDir = path.join(leadsRoot, ASSISTANT, "work");
  const settingsDir = path.join(leadsRoot, ".task-settings");
  const pluginDir = path.join(root, "skills-repo", "content");
  mkdirSync(workDir, { recursive: true });
  mkdirSync(settingsDir, { recursive: true });
  mkdirSync(pluginDir, { recursive: true });
  const settingsPath = path.join(settingsDir, "task-abc123.settings.json");
  writeFileSync(settingsPath, JSON.stringify({ disableAllHooks: false, hooks: {} }));
  const shimPath = path.join(settingsDir, "task-abc123.lwcli");
  writeFileSync(shimPath, "#!/bin/sh\n");
  const lwRoot = path.join(root, "lw");
  const webuiRoot = path.join(root, "webui");
  const sdkSessionsPath = path.join(root, "data", "sdk-sessions.json");
  const claudeExe = path.join(root, "bin", "claude.exe");
  return { root, leadsRoot, workDir, settingsDir, settingsPath, shimPath, pluginDir, lwRoot, webuiRoot, sdkSessionsPath, claudeExe, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** The Write and Edit rules of a folder as Leadwright prints them: forward slashes, a trailing `/**`. */
export function writeRules(folder: string): string[] {
  const base = `${folder.replace(/\\/g, "/").replace(/\/+$/, "")}/**`;
  return [`Write(${base})`, `Edit(${base})`];
}

/** A success reply of `leadwright task-launch-spec <TASK_ID>` for the fixture. */
export function specReply(fx: LeadsFixture, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    contractVersion: 2,
    ok: true,
    command: "task-launch-spec",
    taskId: TASK_ID,
    kind: "task",
    assistant: ASSISTANT,
    skill: "content-plan",
    cwd: fx.workDir,
    settingsPath: fx.settingsPath,
    settingsDir: fx.settingsDir,
    tools: ["Bash", "Read", "Write", "Edit", "Glob", "Grep", "AskUserQuestion", "Skill", "Task", "WebFetch", "WebSearch"],
    allowedTools: ["Bash(lwcli *)", "Read", "Glob", "Grep", "Skill", "Task", "Agent", "WebFetch", "WebSearch", ...writeRules(fx.workDir)],
    permissionMode: "default",
    shimPath: fx.shimPath,
    extraArgs: ["--strict-mcp-config", "--setting-sources", "user"],
    pluginDirs: [fx.pluginDir],
    env: {
      LEADWRIGHT_CLI: path.join(fx.lwRoot, "bin", "leadwright.mjs"),
      LEADWRIGHT_LEADS_ROOT: fx.leadsRoot,
      LEADWRIGHT_CONFIG: path.join(fx.leadsRoot, "daemon-config.json"),
      LEADWRIGHT_TASK_ID: TASK_ID,
      LEADWRIGHT_NO_SESSION_HOOK: "1",
    },
    claudeOnlyEnv: { LEADWRIGHT_ASSISTANT: ASSISTANT },
    firstPromptLine: "/content:content-plan Plan the week - three posts",
    ...overrides,
  };
}

/**
 * For the gated live tests: a one-skill plugin in the fixture's plugin folder, so the first prompt is a valid skill
 * call (the launch check refuses plain text) that makes the model answer one word and use no tool.
 */
export function writeHelloSkill(fx: LeadsFixture): string {
  mkdirSync(path.join(fx.pluginDir, ".claude-plugin"), { recursive: true });
  mkdirSync(path.join(fx.pluginDir, "skills", "hello"), { recursive: true });
  writeFileSync(path.join(fx.pluginDir, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "content", version: "0.0.1", description: "live test plugin" }));
  writeFileSync(path.join(fx.pluginDir, "skills", "hello", "SKILL.md"), "---\nname: hello\ndescription: Answer with one word\n---\nAnswer with the single word pelican and nothing else. Do not use any tool.\n");
  return "/content:hello";
}
