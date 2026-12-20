/*
 * chat-commands.live.test.ts — LIVE: the installed Claude Code CLI keeps the command protocol the chat's
 * slash command list relies on (FR-01.86, unit 3b, E-17). Same gate and harness as
 * chat-cli-contract.live.test.ts: SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1 (`npm run test:live` in server/), by a
 * person, with an authenticated `claude`; listed in scripts/live-test-manifest.ts; never in CI.
 *
 * One real child in an EMPTY temp folder (a tiny model, one model turn, one compact), then a resume and a fork
 * that each ask for a command answered without a model turn. Nothing outside the folder is touched: the user's
 * Claude settings file is hashed before and compared after.
 *
 * The answer to `initialize` carries the operator's account (e-mail, organisation), a process id, a home folder
 * and the model list: this test reads only the fields it asserts on, prints key NAMES only, and never records it.
 * Only the compact and the clear exchange are recorded (SHIPWRIGHT_CHAT_RECORD_FIXTURES=<dir>); the outputs of
 * /context, /usage and /mcp (account, skills, servers, usage) are never recorded or printed.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveClaudeExecutable } from "../external/assistant-start/claude-launch.js";
import { buildChatArgv } from "./chat-argv.js";
import { readCommands } from "./chat-commands.js";
import { buildChatEnv, toSpawnEnv } from "./chat-env.js";
import { createSanitizer } from "./chat-fixture-sanitize.js";
import { assistantText, initOf, LiveChild, resultOf } from "./chat-live-harness.js";
import { encodeDeny, encodeInitialize, encodeUserMessage, type CliEvent } from "./chat-protocol.js";

function liveTestsRequested(): boolean {
  return process.env.SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS === "1";
}

const TURN_MS = 120_000;
const SETTINGS = path.join(os.homedir(), ".claude", "settings.json");
const settingsHash = (): string => (existsSync(SETTINGS) ? createHash("sha256").update(readFileSync(SETTINGS)).digest("hex") : "absent");

/** A compact, text-free label of one event (the live outputs carry the operator's data). */
function label(e: CliEvent): string {
  if (e.kind === "user_replay") return `user_replay(isReplay=${e.isReplay === true},toolResults=${e.toolResults.length})`;
  if (e.kind === "ignored") return e.reason;
  if (e.kind === "assistant") return `assistant(${e.blocks.map((b) => b.type).join("+")})`;
  if (e.kind === "stream") return `stream:${e.event.type}`;
  return e.kind;
}

describe.skipIf(!liveTestsRequested())("LIVE: the claude CLI keeps the command protocol the chat's slash command list uses", () => {
  let work = "";
  let exe = "";
  let main: LiveChild;
  let before = "";
  const sessionId = randomUUID();
  const recorded = new Map<string, string[]>();
  const shapes: string[] = [];
  const facts: string[] = [];
  let offeredNames: string[] = [];
  const note = (s: string): void => { facts.push(s); console.log(s); };
  const spawnChild = (uuid: string, over: { sessionExists?: boolean; parent?: string } = {}): LiveChild =>
    new LiveChild(exe, buildChatArgv({ task: { sessionUuid: uuid, cwd: work, title: "chat commands contract", pluginDirs: [], ...(over.parent ? { parentSessionUuid: over.parent } : {}) }, sessionExists: over.sessionExists ?? false, mode: "default", model: "haiku", extraAddDirs: [work] }), work, toSpawnEnv(buildChatEnv()));
  const deny = (r: { requestId: string }): string => encodeDeny(r.requestId, "contract test: not expected");
  /** A command answered without a model turn: a successful result, zero output tokens. Returns the events of the turn. */
  async function local(child: LiveChild, text: string): Promise<CliEvent[]> {
    const events = await child.turn(text, encodeUserMessage(text), deny, undefined, TURN_MS);
    shapes.push(`${text.split(" ")[0]}: ${events.map(label).join(", ")}`);
    const result = resultOf(events);
    expect(result.subtype, `${text} ends in a success result`).toBe("success");
    expect(result.isError).toBe(false);
    expect(result.usage.outputTokens, `${text} runs without a model turn`).toBe(0);
    return events;
  }

  beforeAll(() => {
    const found = resolveClaudeExecutable();
    if (!found.ok) throw new Error(`live test needs the claude CLI: ${found.reason}`);
    exe = found.file;
    before = settingsHash();
    work = realpathSync(mkdtempSync(path.join(os.tmpdir(), "chat-commands-contract-")));
    mkdirSync(path.join(work, ".claude", "commands"), { recursive: true });
    writeFileSync(path.join(work, ".claude", "commands", "chat-contract-ping.md"), "Reply with exactly the single word PONGCMD and nothing else.\n");
    main = spawnChild(sessionId);
  });

  afterAll(() => {
    main?.kill();
    note(`LIVE-SHAPE sequences (labels only):\n${shapes.map((s) => `  ${s}`).join("\n")}`);
    const dir = process.env.SHIPWRIGHT_CHAT_RECORD_FIXTURES;
    if (dir && recorded.size > 0) {
      const sanitize = createSanitizer({ workDirs: [work], otherDirs: [os.tmpdir(), os.homedir()], redactWords: os.userInfo().username.split(/(?=[A-Z])|[^A-Za-z0-9]+/) });
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "_live-shapes.txt"), `${shapes.join("\n")}\n${facts.join("\n")}\n`); // labels only, never fixtures
      for (const [name, lines] of recorded) writeFileSync(path.join(dir, `${name}.stream.txt`), `${lines.map(sanitize).filter((l): l is string => l !== null).join("\n")}\n`);
    }
    try {
      if (work !== "") rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      /* the OS temp cleaner removes it later */
    }
  });

  it("step 1: initialize is answered without a turn, lists the folder's command as project and marks the proven built-ins", async () => { // @covers FR-01.86
    main.send(encodeInitialize("cmd-init"));
    const answer = await main.controlResponse("cmd-init", 60_000);
    expect(answer.ok, "a success control_response").toBe(true);
    const response = answer.response ?? {};
    const commands = response.commands;
    expect(Array.isArray(commands), "response.commands is an array").toBe(true);
    const list = commands as Record<string, unknown>[];
    const keys = new Set(list.flatMap((c) => Object.keys(c)));
    note(`LIVE-SHAPE initialize: response keys = ${Object.keys(response).sort().join(",")}; command entry keys = ${Array.from(keys).sort().join(",")}; entries = ${list.length}`);
    const byName = new Map(list.map((c) => [c.name, c]));
    expect(byName.get("chat-contract-ping")?.source, "the folder's own command").toBe("project");
    for (const name of ["compact", "context", "usage", "effort", "mcp", "clear"]) expect(byName.get(name)?.builtin, `${name} is marked built-in`).toBe(true);
    // What the production filter makes of the real answer.
    const set = readCommands(response);
    expect(set, "the production reader accepts the real answer").not.toBeNull();
    const offered = set?.commands.map((c) => c.name) ?? [];
    offeredNames = offered;
    expect(offered).toContain("chat-contract-ping");
    for (const name of ["compact", "context", "usage", "effort", "mcp"]) expect(offered).toContain(name);
    for (const name of ["clear", "reset", "new", "config", "rename", "doctor"]) expect(offered, `${name} is never offered`).not.toContain(name);
    note(`LIVE-SHAPE offered kinds: ${JSON.stringify(Object.fromEntries(["builtin", "project", "skill"].map((k) => [k, set?.commands.filter((c) => c.kind === k).length])))}; clear aliases: ${(set?.clearNames ?? []).join(",")}`);
  }, 90_000);

  it("step 2: the start line of a fresh start carries the pre-bound session id (E-7), and a normal turn works", async () => { // @covers FR-01.86
    const events = await main.turn("turn 1", encodeUserMessage("Reply with the single word ok and nothing else."), deny, undefined, TURN_MS);
    expect(initOf(events)?.sessionId, "fresh start: the start line's session id is the pre-bound one").toBe(sessionId);
    expect(resultOf(events).subtype).toBe("success");
    expect(assistantText(events)).toMatch(/ok/i);
    // AC-5: nothing the start line calls terminal-only, and none of the known terminal or clearing commands, is offered. The engine itself drops the start line's names (chat-command-state.ts), so apply the same rule here.
    const terminal = initOf(events)?.terminalCommands ?? [];
    note(`LIVE-SHAPE start line lists ${terminal.length} terminal-only names`);
    const stillOffered = offeredNames.filter((n) => !terminal.includes(n.toLowerCase()));
    for (const n of ["logout", "login", "exit", "config", "rename", "clear", "reset", "new", ...terminal]) expect(stillOffered, `${n} is never offered`).not.toContain(n);
  }, TURN_MS + 10_000);

  it.each([["/context"], ["/usage"], ["/effort low"], ["/mcp"]])("step 3: %s ends in a successful result without a model turn", async (text) => { // @covers FR-01.86
    const events = await local(main, text);
    expect(initOf(events)?.sessionId).toBe(sessionId);
    const answered = events.some((e) => e.kind === "assistant" && e.blocks.some((b) => b.type === "text" && b.text.trim() !== "")) || events.some((e) => e.kind === "user_replay" && (e.text ?? "").includes("<local-command-stdout>"));
    note(`LIVE-SHAPE ${text.split(" ")[0]}: output arrives as ${events.some((e) => e.kind === "assistant") ? "an assistant line" : "a replayed user line"}; non-empty = ${answered}`);
    expect(answered, `${text} printed its output somewhere the engine reads`).toBe(true);
  }, TURN_MS + 10_000);

  it("step 4: /compact after a turn prints the compact boundary, an unmarked summary line and a local echo", async () => { // @covers FR-01.86
    const from = main.lines.length;
    const events = await main.turn("/compact", encodeUserMessage("/compact"), deny, undefined, TURN_MS); // a compact summarises, so it is a model call: no zero-token assertion
    shapes.push(`/compact: ${events.map(label).join(", ")}`);
    recorded.set("compact", main.lines.slice(from));
    expect(resultOf(events).subtype).toBe("success");
    expect(events.some((e) => e.kind === "compact_boundary"), "a compact_boundary line").toBe(true);
    const users = events.filter((e): e is Extract<CliEvent, { kind: "user_replay" }> => e.kind === "user_replay");
    expect(users.some((u) => u.isReplay !== true && (u.text ?? "") !== ""), "a summary line that is not a replay").toBe(true);
    expect(users.some((u) => u.isReplay === true && (u.text ?? "").includes("<local-command-stdout>")), "the replayed local echo").toBe(true);
  }, TURN_MS + 10_000);

  it("step 5: /clear prints a reset line and a start line with a NEW session id", async () => { // @covers FR-01.86
    const from = main.lines.length;
    const events = await main.turn("/clear", encodeUserMessage("/clear"), deny, undefined, TURN_MS);
    shapes.push(`/clear: ${events.map(label).join(", ")}`);
    recorded.set("clear", main.lines.slice(from));
    expect(events.some((e) => e.kind === "ignored" && e.reason === "conversation_reset"), "a conversation_reset line").toBe(true);
    const init = initOf(events);
    expect(init?.sessionId, "a start line").toBeTypeOf("string");
    expect(init?.sessionId, "a NEW session id").not.toBe(sessionId);
    expect(resultOf(events).subtype).toBe("success");
    const code = await main.waitForExit(15_000).then((c) => `exited with code ${c}`, () => "still running after 15 s");
    note(`LIVE-SHAPE after /clear: the process ${code}`);
  }, TURN_MS + 30_000);

  it("step 6: a resume carries the bound session id in its start line (E-7)", async () => { // @covers FR-01.86
    main.kill();
    const child = spawnChild(sessionId, { sessionExists: true });
    try {
      child.send(encodeInitialize("probe-init-resume")); // the manager writes it first, before the first message
      const events = await local(child, "/context");
      expect(initOf(events)?.sessionId, "resume: the start line's session id is the pre-bound one").toBe(sessionId);
      // One real model turn after initialize, and a permission request that is denied: it must still arrive in this mode.
      let asked = false;
      const turn = await child.turn("resume turn", encodeUserMessage("Create a file nope-resume.txt in the current folder containing: no. Use the Write tool."), (r) => {
        if (r.toolName === "Write") asked = true;
        return encodeDeny(r.requestId, "The user denied this tool call.");
      }, undefined, TURN_MS);
      expect(initOf(turn)?.sessionId, "resume: the start line of a model turn still carries the bound id").toBe(sessionId);
      expect(asked, "the permission request still arrives after initialize").toBe(true);
      expect(existsSync(path.join(work, "nope-resume.txt"))).toBe(false);
    } finally {
      child.kill();
    }
  }, TURN_MS + 10_000);

  it("step 7: a fork carries the bound (new) session id in its start line (E-7)", async () => { // @covers FR-01.86
    const forkId = randomUUID();
    const child = spawnChild(forkId, { parent: sessionId });
    try {
      child.send(encodeInitialize("probe-init-fork")); // the manager writes it first, before the first message
      const events = await local(child, "/context");
      expect(initOf(events)?.sessionId, "fork: the start line's session id is the pre-bound one").toBe(forkId);
      const turn = await child.turn("fork turn", encodeUserMessage("Reply with exactly: OK"), deny, undefined, TURN_MS);
      expect(initOf(turn)?.sessionId, "fork: the start line of a model turn still carries the bound id").toBe(forkId);
      expect(resultOf(turn).subtype).toBe("success");
    } finally {
      child.kill();
    }
  }, TURN_MS + 10_000);

  it("step 8: the user's Claude settings file is byte-identical afterwards", () => { // @covers FR-01.86
    expect(settingsHash(), "~/.claude/settings.json was changed during the run").toBe(before);
  });
});
