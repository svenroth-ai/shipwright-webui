import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkFolderTrust } from "../external/assistant-start/folder-trust.js";
import { claudeProfileRoot, configuredClaudeProfile } from "./claude-profile.js";

const PREFIX = "claude-profile-test-";
const BASE = path.resolve(os.tmpdir());
const B = "\\";
const NUL = String.fromCharCode(0);
const win = path.sep === B;
const home = () => path.resolve(path.sep, "h");
const abs = path.resolve(path.sep, "p", "x");
let root: string | undefined;

async function makeRoot(): Promise<string> {
  root = await mkdtemp(path.join(BASE, PREFIX));
  return root;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.resetModules();
  const dir = root;
  root = undefined;
  if (dir && path.dirname(path.resolve(dir)) === BASE && path.basename(dir).startsWith(PREFIX)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("claude profile resolution", () => {
  it("defaults when unset or blank", () => {
    for (const v of [undefined, "", " \t "]) {
      expect(configuredClaudeProfile({ CLAUDE_CONFIG_DIR: v })).toBeUndefined();
      expect(claudeProfileRoot({ CLAUDE_CONFIG_DIR: v }, home)).toBe(path.join(home(), ".claude"));
    }
  });

  it("accepts a trimmed absolute path", () => {
    expect(claudeProfileRoot({ CLAUDE_CONFIG_DIR: ` ${abs} ` }, home)).toBe(abs);
  });

  it("rejects relative, ambiguous and NUL values", () => {
    const bad = [
      "rel/dir",
      "./x",
      "~/x",
      abs + NUL,
      ...(win
        ? [B + "rooted", "/rooted", "C:rel", B + B + "?" + B + "C:" + B + "x", B + B + "server"]
        : ["C:" + B + "x"]),
    ];
    for (const v of bad) {
      expect(() => configuredClaudeProfile({ CLAUDE_CONFIG_DIR: v })).toThrow(/CLAUDE_CONFIG_DIR/);
    }
  });

  it.runIf(win)("accepts drive-qualified and UNC paths", () => {
    const drive = "C:" + B + "x";
    const unc = B + B + "server" + B + "share" + B + "x";
    expect(configuredClaudeProfile({ CLAUDE_CONFIG_DIR: drive })).toBe(drive);
    expect(configuredClaudeProfile({ CLAUDE_CONFIG_DIR: unc })).toBe(unc);
  });

  it("resolves the folder trust path", () => {
    const readFileSync = vi.fn(() => "{}");
    const check = (dir?: string) => checkFolderTrust(abs, {
      env: { CLAUDE_CONFIG_DIR: dir }, homedir: home, readFileSync,
    });
    check(abs);
    expect(readFileSync).toHaveBeenLastCalledWith(path.join(abs, ".claude.json"), "utf8");
    check();
    expect(readFileSync).toHaveBeenLastCalledWith(path.join(home(), ".claude.json"), "utf8");
    check("  ");
    expect(readFileSync).toHaveBeenLastCalledWith(path.join(home(), ".claude.json"), "utf8");
    expect(check("relative").trusted).toBe(false);
    expect(readFileSync).toHaveBeenCalledTimes(3);
  });
});

describe("import-time defaults", () => {
  it("uses the configured profile for watcher lookups and sessions dir", async () => {
    const r = await makeRoot();
    const fakeHome = path.join(r, "home");
    const profile = path.join(r, "profile");
    const configuredUuid = randomUUID();
    const defaultUuid = randomUUID();
    const configuredFile = path.join(profile, "projects", "p", `${configuredUuid}.jsonl`);
    const defaultFile = path.join(fakeHome, ".claude", "projects", "p", `${defaultUuid}.jsonl`);
    for (const f of [configuredFile, defaultFile]) {
      await mkdir(path.dirname(f), { recursive: true });
      await writeFile(f, "{}\n");
    }

    vi.stubEnv("HOME", fakeHome);
    vi.stubEnv("USERPROFILE", fakeHome);
    vi.stubEnv("CLAUDE_CONFIG_DIR", profile);
    vi.resetModules();

    const watcherMod = await import("./session-watcher.js");
    const remoteMod = await import("./session-info/remote-control.js");
    expect(watcherMod.PROJECTS_DIR).toBe(path.join(profile, "projects"));
    expect(remoteMod.CLAUDE_SESSIONS_DIR).toBe(path.join(profile, "sessions"));

    const sessions = path.join(profile, "sessions");
    await mkdir(sessions, { recursive: true });
    await writeFile(path.join(sessions, "1234.json"), JSON.stringify({ sessionId: configuredUuid, bridgeSessionId: "fixture", pid: 1234 }));
    expect((await remoteMod.detectRemoteControl(configuredUuid, false, { isPidAlive: () => true })).active).toBe(true);
    const watcher = new watcherMod.SessionWatcher();
    const single = await watcher.findByUuid(configuredUuid);
    expect(single).not.toBeNull();
    expect(await realpath(single!.path)).toBe(await realpath(configuredFile));
    expect(await watcher.findByUuid(defaultUuid)).toBeNull();

    const many = await watcher.findManyByUuid(new Set([configuredUuid, defaultUuid]));
    expect(many.has(configuredUuid)).toBe(true);
    expect(many.has(defaultUuid)).toBe(false);
    expect(await realpath(many.get(configuredUuid)!.path)).toBe(await realpath(configuredFile));
  });

  it("never falls back when the configured folder is missing", async () => {
    const r = await makeRoot();
    const id = randomUUID();
    const p = path.join(r, ".claude", "projects", "p");
    await mkdir(p, { recursive: true });
    await writeFile(path.join(p, id + ".jsonl"), "{}");
    vi.stubEnv("HOME", r);
    vi.stubEnv("USERPROFILE", r);
    vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(r, "absent"));
    vi.resetModules();
    const { SessionWatcher } = await import("./session-watcher.js");
    const watcher = new SessionWatcher();
    expect(await watcher.findByUuid(id)).toBeNull();
    expect((await watcher.findManyByUuid(new Set([id]))).size).toBe(0);
  });

  it("fails at import with an explicit error for invalid values", async () => {
    vi.stubEnv("CLAUDE_CONFIG_DIR", "relative/dir");
    vi.resetModules();
    await expect(import("./session-watcher.js")).rejects.toThrow(/CLAUDE_CONFIG_DIR/);
  });
});
