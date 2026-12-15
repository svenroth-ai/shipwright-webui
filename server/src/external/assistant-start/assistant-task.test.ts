/*
 * assistant-task.test.ts — who owns a task's terminal, whether Claude Code
 * trusts the working folder, and the daemon token check (assistant-sessions
 * WU 4A1). Pure functions over injected reads; nothing touches the real
 * leads folder, the real ~/.claude.json or the real secrets folder.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";

import type { LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import { verifyDaemonToken } from "../../core/leadwright-daemon-token.js";
import { classifyAssistantTask, shellRefusalFor } from "./assistant-task.js";
import { checkFolderTrust } from "./folder-trust.js";

const withAssistants = (ids: string[]): LeadwrightStateResult => ({
  ok: true,
  state: { schemaVersion: 1, assistants: Object.fromEntries(ids.map((id) => [id, {} as never])) },
});
const read = (r: LeadwrightStateResult) => () => r;

describe("classifyAssistantTask (presence gating)", () => {
  // @covers FR-01.10
  it("an unmarked task is never an assistant's, without reading Leadwright's state", () => {
    let reads = 0;
    const verdict = classifyAssistantTask({}, "/leads", () => {
      reads++;
      return withAssistants(["planner"]);
    });
    expect(verdict).toEqual({ kind: "not_assistant" });
    expect(reads).toBe(0);
  });

  // @covers FR-01.10
  it("absent leadwright.json means Leadwright is not set up: no task is an assistant's", () => {
    expect(classifyAssistantTask({ claimedBy: "planner" }, "/leads", read({ ok: false, reason: "absent" }))).toEqual({ kind: "not_assistant" });
  });

  // @covers FR-01.10
  it("a broken state file is not treated as absent: a claimed task gets no shell", () => {
    const verdict = classifyAssistantTask({ claimedBy: "planner" }, "/leads", read({ ok: false, reason: "invalid", detail: "x" }));
    expect(verdict.kind).toBe("unknown");
    expect(shellRefusalFor(verdict)).toMatch(/no plain shell/);
  });

  // @covers FR-01.10
  it("a task claimed by an assistant, or carrying a Leadwright task kind, is an assistant's; a lead's claim is not", () => {
    const state = read(withAssistants(["planner"]));
    expect(classifyAssistantTask({ claimedBy: "planner" }, "/leads", state)).toEqual({ kind: "assistant", assistant: "planner" });
    expect(classifyAssistantTask({ leadTaskKind: "skill_check" as never }, "/leads", state)).toEqual({ kind: "assistant", assistant: null });
    expect(classifyAssistantTask({ claimedBy: "cto-lead" }, "/leads", state)).toEqual({ kind: "not_assistant" });
    expect(shellRefusalFor({ kind: "not_assistant" })).toBeNull();
  });

  // @covers FR-01.10
  it("a state file without an assistants map is read as no assistants", () => {
    const r: LeadwrightStateResult = { ok: true, state: { schemaVersion: 1 } };
    expect(classifyAssistantTask({ claimedBy: "planner" }, "/leads", read(r))).toEqual({ kind: "not_assistant" });
  });
});

describe("checkFolderTrust", () => {
  const deps = (projects: Record<string, unknown>, platform: NodeJS.Platform = "win32") => ({
    platform,
    env: { CLAUDE_CONFIG_DIR: path.resolve("/cfg") },
    readFileSync: (p: string) => {
      expect(p).toBe(path.join(path.resolve("/cfg"), ".claude.json"));
      return JSON.stringify({ projects });
    },
  });

  // @covers FR-01.10
  it("a trusted parent folder trusts every assistant's working folder below it (spike 1)", () => {
    const leads = path.resolve("/x/leads");
    const key = leads.replace(/\\/g, "/").toUpperCase();
    const res = checkFolderTrust(path.join(leads, "planner", "work"), deps({ [key]: { hasTrustDialogAccepted: true } }));
    expect(res).toEqual({ trusted: true, by: key });
  });

  // @covers FR-01.10
  it("an untrusted or unreadable settings file refuses", () => {
    expect(checkFolderTrust(path.resolve("/x/leads/a/work"), deps({ "/elsewhere": { hasTrustDialogAccepted: true } }))).toMatchObject({ trusted: false });
    expect(checkFolderTrust(path.resolve("/x"), deps({ [path.resolve("/x").replace(/\\/g, "/")]: { hasTrustDialogAccepted: false } }))).toMatchObject({ trusted: false });
    expect(
      checkFolderTrust("/x", {
        env: {},
        homedir: () => "/home",
        readFileSync: () => {
          throw new Error("ENOENT");
        },
      }),
    ).toMatchObject({ trusted: false });
  });
});

describe("verifyDaemonToken", () => {
  const TOKEN = "A".repeat(43);
  const deps = (file: (() => string) | string) => ({
    env: { LEADWRIGHT_DAEMON_CONFIG: undefined, LEADWRIGHT_LEADS_ROOT: "/leads" },
    homedir: () => "/home",
    existsSync: () => false,
    username: () => "tester",
    readFileSync: (p: string) => {
      expect(p).toBe(path.join("/home", ".leadwright-secrets", "daemon.token"));
      return typeof file === "string" ? file : file();
    },
  });

  // @covers FR-01.71
  it("accepts the token in daemon.token, re-reading the file on every call", () => {
    let reads = 0;
    const d = deps(() => {
      reads++;
      return `${TOKEN}\n`;
    });
    expect(verifyDaemonToken(TOKEN, d)).toEqual({ ok: true });
    expect(verifyDaemonToken(TOKEN, d)).toEqual({ ok: true });
    expect(reads).toBe(2);
  });

  // @covers FR-01.71
  it("denies a wrong token, a missing file and a malformed file", () => {
    expect(verifyDaemonToken("B".repeat(43), deps(TOKEN))).toMatchObject({ ok: false, reason: "token_mismatch" });
    expect(verifyDaemonToken(TOKEN, deps("short"))).toMatchObject({ ok: false, reason: "malformed" });
    const missing = deps(() => {
      throw Object.assign(new Error("nope"), { code: "ENOENT" });
    });
    expect(verifyDaemonToken(TOKEN, missing)).toMatchObject({ ok: false, reason: "missing" });
    expect(verifyDaemonToken("", deps(TOKEN))).toMatchObject({ ok: false });
  });
});
