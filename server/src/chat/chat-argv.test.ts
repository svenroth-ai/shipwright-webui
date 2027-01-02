/*
 * chat-argv.test.ts — argv and env of a chat child (FR-01.86, AC-2, E-1, E-2,
 * E-15, E-20) and the shared launch model it comes from.
 */
import { describe, expect, it } from "vitest";

import { parseClaudeVersion } from "../core/cli-compat.js";
import { buildCopyCommands } from "../core/launcher.js";
import { buildChatArgv, CHAT_FIXED_FLAGS, planOf, type ChatArgvTask } from "./chat-argv.js";
import { CHAT_MIN_CLI, CHAT_VERIFIED_CLI, judgeCliVersion } from "./chat-cli-version.js";
import { buildChatEnv } from "./chat-env.js";

const UUID = "11111111-2222-4333-8444-555555555555";
const PARENT = "99999999-2222-4333-8444-555555555555";
const task: ChatArgvTask = { sessionUuid: UUID, cwd: "/work/project", title: "My task", pluginDirs: ["/plug/a", "/plug/b"] };
const at = (argv: string[], flag: string): string[] => argv.flatMap((a, i) => (a === flag ? [argv[i + 1] as string] : []));

describe("chat argv (AC-2, E-1, E-2)", () => {
  it("fresh: every fixed flag, the mode, --session-id, --add-dir, --name and every plugin dir", () => { // @covers FR-01.86
    const argv = buildChatArgv({ task, sessionExists: false, mode: "default" });
    expect(argv.slice(0, CHAT_FIXED_FLAGS.length)).toEqual([...CHAT_FIXED_FLAGS]);
    for (const f of ["-p", "--verbose", "--include-partial-messages", "--replay-user-messages"]) expect(argv).toContain(f);
    expect(at(argv, "--input-format")).toEqual(["stream-json"]);
    expect(at(argv, "--output-format")).toEqual(["stream-json"]);
    expect(at(argv, "--permission-prompt-tool")).toEqual(["stdio"]);
    expect(at(argv, "--permission-mode")).toEqual(["default"]);
    expect(at(argv, "--session-id")).toEqual([UUID]);
    expect(at(argv, "--name")).toEqual(["My task"]);
    expect(at(argv, "--add-dir")).toEqual(["/work/project"]);
    expect(at(argv, "--plugin-dir")).toEqual(["/plug/a", "/plug/b"]);
    expect(argv).not.toContain("--resume");
  });

  it("--permission-mode is always passed with the requested mode, and --model only when set", () => { // @covers FR-01.86
    for (const mode of ["default", "acceptEdits", "auto", "plan"] as const) expect(at(buildChatArgv({ task, sessionExists: false, mode }), "--permission-mode")).toEqual([mode]);
    expect(buildChatArgv({ task, sessionExists: false, mode: "default" })).not.toContain("--model");
    expect(at(buildChatArgv({ task, sessionExists: false, mode: "default", model: "haiku" }), "--model")).toEqual(["haiku"]);
  });

  it("keeps organization conversation read-only on both initial launch and resume",()=>{
    for(const sessionExists of [false,true]){
      const argv=buildChatArgv({task,sessionExists,mode:"auto",organizationCreator:true});
      expect(argv).toContain("--safe-mode");
      expect(at(argv,"--tools")).toEqual([""]);
      expect(at(argv,"--disallowedTools")).toEqual(["*"]);
      expect(at(argv,"--permission-mode")).toEqual(["default"]);
      expect(argv).not.toContain("--add-dir");
      expect(argv).not.toContain("--plugin-dir");
    }
  });
  it("never contains bypassPermissions or --dangerously-skip-permissions", () => { // @covers FR-01.86
    const all = (["fresh", "resume", "fork"] as const).flatMap((p) => buildChatArgv({ task: { ...task, ...(p === "fork" ? { parentSessionUuid: PARENT } : {}) }, sessionExists: p === "resume", mode: "plan" }));
    expect(all.join(" ")).not.toMatch(/bypass|dangerously/i);
  });

  it("resume when the session file exists: --resume <uuid> without --session-id, plugin dirs re-passed", () => { // @covers FR-01.86
    const argv = buildChatArgv({ task, sessionExists: true, mode: "default" });
    expect(at(argv, "--resume")).toEqual([UUID]);
    expect(argv).not.toContain("--session-id");
    expect(at(argv, "--plugin-dir")).toEqual(["/plug/a", "/plug/b"]);
  });

  it("a never-started fork task forks its parent and pre-binds its own id; a started one resumes", () => { // @covers FR-01.86
    const fork = { ...task, parentSessionUuid: PARENT };
    expect(planOf(fork, false)).toBe("fork");
    const argv = buildChatArgv({ task: fork, sessionExists: false, mode: "default" });
    expect(at(argv, "--resume")).toEqual([PARENT]);
    expect(argv).toContain("--fork-session");
    expect(at(argv, "--session-id")).toEqual([UUID]);
    expect(planOf(fork, true)).toBe("resume");
  });

  it("the pastes folder is a further --add-dir (E-20)", () => { // @covers FR-01.86
    expect(at(buildChatArgv({ task, sessionExists: false, mode: "default", extraAddDirs: ["/data/pastes"] }), "--add-dir")).toEqual(["/work/project", "/data/pastes"]);
  });

  it("a hostile title stays ONE argv element with no leading dash and no control characters", () => { // @covers FR-01.86
    const argv = buildChatArgv({ task: { ...task, title: '--dangerously-skip-permissions "; rm -rf /\n& calc | x' }, sessionExists: false, mode: "default" });
    const name = at(argv, "--name");
    expect(name).toHaveLength(1);
    expect(name[0]).not.toMatch(/^-/);
    expect(name[0]).not.toMatch(/[\r\n"]/);
    expect(argv).not.toContain("--dangerously-skip-permissions");
  });

  it("an empty title still yields a name", () => { // @covers FR-01.86
    expect(at(buildChatArgv({ task: { ...task, title: "  " }, sessionExists: false, mode: "default" }), "--name")[0]).toBeTruthy();
  });
});

describe("the shared launch model feeds the terminal command strings unchanged", () => {
  it("buildCopyCommands output for fresh, resume, fork, title and plugin dirs is byte-identical to the pinned strings", () => { // @covers FR-01.86
    const base = { sessionUuid: UUID, cwd: "/work/project", pluginDirs: ["/plug/a"], title: "My task" };
    expect(buildCopyCommands(base).posix).toBe(`cd '/work/project' && claude --session-id '${UUID}' --add-dir '/work/project' --name 'My task' --plugin-dir '/plug/a'`);
    expect(buildCopyCommands({ ...base, resume: true }).posix).toBe(`cd '/work/project' && claude --add-dir '/work/project' --resume '${UUID}' --name 'My task' --plugin-dir '/plug/a'`);
    expect(buildCopyCommands({ ...base, fork: true, parentSessionUuid: PARENT }).posix).toBe(`cd '/work/project' && claude --session-id '${UUID}' --add-dir '/work/project' --resume '${PARENT}' --fork-session --name 'My task' --plugin-dir '/plug/a'`);
  });
});

describe("chat env (E-15): a table pins what is kept and what is stripped", () => {
  const server: NodeJS.ProcessEnv = {
    PATH: "/bin", HOME: "/home/u", ANTHROPIC_API_KEY: "k", CLAUDE_CODE_OAUTH_TOKEN: "t", ANTHROPIC_AUTH_TOKEN: "a",
    CLAUDE_CODE_CHILD_SESSION: "1", CLAUDE_CODE_SESSION_ID: "x", CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_NO_FLICKER: "1",
    CODEXTENDER_AUTH_TOKEN: "p", SHIPWRIGHT_LEADS_ROUTE_SECRET: "s", SHIPWRIGHT_SOMETHING_TOKEN: "t", SHIPWRIGHT_THING_PASSWORD: "p", SHIPWRIGHT_API_KEY: "k",
    LEADWRIGHT_CLI: "c", LEADWRIGHT_LEADS_ROOT: "r", LEADWRIGHT_TASK_ID: "t", PORT: "3847", VITE_PORT: "5173", HONO_HOST: "true", SHIPWRIGHT_TERMINAL_IDLE_TIMEOUT_MS: "5",
  };
  const env = buildChatEnv(server);
  it.each(["PATH", "HOME", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN", "SHIPWRIGHT_TERMINAL_IDLE_TIMEOUT_MS"])("keeps %s", (k) => { // @covers FR-01.86
    expect(env[k]).toBe(server[k]);
  });
  it.each(["CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_SESSION_ID", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_NO_FLICKER", "CODEXTENDER_AUTH_TOKEN", "SHIPWRIGHT_LEADS_ROUTE_SECRET", "SHIPWRIGHT_SOMETHING_TOKEN", "SHIPWRIGHT_THING_PASSWORD", "SHIPWRIGHT_API_KEY", "LEADWRIGHT_CLI", "LEADWRIGHT_LEADS_ROOT", "LEADWRIGHT_TASK_ID", "PORT", "VITE_PORT", "HONO_HOST"])("strips %s", (k) => { // @covers FR-01.86
    expect(env[k]).toBeUndefined();
  });
});

describe("CLI version (E-17)", () => {
  const info = (raw: string) => ({ raw, parsed: parseClaudeVersion(raw) });
  it("is ok on the verified version, newer above it, unverified between the minimum and it, unsupported below the minimum or when unreadable", () => { // @covers FR-01.86
    expect(CHAT_MIN_CLI).toBe("2.1.353");
    expect(judgeCliVersion(info(`${CHAT_VERIFIED_CLI} (Claude Code)`)).kind).toBe("ok");
    expect(judgeCliVersion(info("2.1.400 (Claude Code)")).kind).toBe("newer");
    expect(judgeCliVersion(info("3.0.0 (Claude Code)")).kind).toBe("newer");
    expect(judgeCliVersion(info("2.1.354 (Claude Code)")).kind).toBe("unverified");
    expect(judgeCliVersion(info("2.1.352 (Claude Code)")).kind).toBe("unsupported");
    expect(judgeCliVersion(info("1.9.9")).kind).toBe("unsupported");
    expect(judgeCliVersion({ raw: "garbage", parsed: null }).kind).toBe("unsupported");
  });
});

describe("the title is data, never an option (E-1)", () => {
  it("a title made of an option and its value cannot start the --name value with a dash and stays one element", () => { // @covers FR-01.86
    const argv = buildChatArgv({ task: { ...task, title: "--permission-mode bypassPermissions" }, sessionExists: false, mode: "default" });
    const name = at(argv, "--name");
    expect(name).toHaveLength(1);
    expect(name[0]).not.toMatch(/^-/);
    expect(argv).not.toContain("bypassPermissions");
    expect(at(argv, "--permission-mode")).toEqual(["default"]);
    expect(argv[argv.indexOf("--name") + 1]).toBe(name[0]);
  });
});
