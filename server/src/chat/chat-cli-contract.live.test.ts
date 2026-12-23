/*
 * chat-cli-contract.live.test.ts — LIVE: the installed Claude Code CLI still
 * speaks the stream-json control protocol the chat engine relies on (FR-01.86,
 * AC-11, E-21).
 *
 * Gated: runs only with SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1 (`npm run
 * test:live` in server/), by a person, on a machine with an authenticated
 * `claude` CLI. Listed in scripts/live-test-manifest.ts; never in CI.
 *
 * Every step is its own named `it`, so a failure names the step that broke.
 * The steps share one child process (that is part of what is proven: one
 * process, many turns), except the slash command and the EOF check, which need
 * their own. All work happens in an EMPTY temp folder this test creates; the
 * prompts are harmless (write hello.txt, answer a colour question) and every
 * permission request is answered by this test, so nothing outside the folder is
 * ever touched. No bypass mode, no network tool, no destructive command.
 *
 * The test talks to the child only through chat-protocol.ts, so it proves the
 * production encoders and parser. With SHIPWRIGHT_CHAT_RECORD_FIXTURES=<dir> it
 * also writes the lines it saw, sanitized (chat-fixture-sanitize.ts), as the
 * fixtures of the unit tests. A step the CLI does not support is not faked:
 * the failure message carries what the CLI really did.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveClaudeExecutable } from "../external/assistant-start/claude-launch.js";
import { buildChatArgv } from "./chat-argv.js";
import { buildChatEnv, toSpawnEnv } from "./chat-env.js";
import { createSanitizer } from "./chat-fixture-sanitize.js";
import { processStartTime } from "../core/process-start-time.js";
import { CLAUDE_SESSIONS_DIR } from "../core/session-info/remote-control.js";
import { assistantText, diagnostics, initOf, LiveChild, resultOf, type RequestHandler } from "./chat-live-harness.js";
import { encodeAllow, encodeCancelAsyncMessage, encodeDeny, encodeInitialize, encodeInterrupt, encodeRemoteControl, encodeSetModel, encodeSetPermissionMode, encodeUserMessage, type CliEvent } from "./chat-protocol.js";

function liveTestsRequested(): boolean {
  return process.env.SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS === "1";
}

const TURN_MS = 120_000;
type Request = Parameters<RequestHandler>[0];

describe.skipIf(!liveTestsRequested())("LIVE: the claude CLI keeps the stream-json control protocol the chat engine uses", () => {
  let work = "";
  let exe = "";
  let main: LiveChild;
  const sessionId = randomUUID();
  const recorded = new Map<string, string[]>();
  const requests: Request[] = [];

  const record = (name: string, child: LiveChild, from: number): void => {
    recorded.set(name, child.lines.slice(from));
  };
  /** The engine's REAL argv (E-21): what the live test proves is what the server spawns. */
  const spawnChild = (uuid: string, title: string, pluginDirs: string[] = []): LiveChild =>
    new LiveChild(exe, buildChatArgv({ task: { sessionUuid: uuid, cwd: work, title, pluginDirs }, sessionExists: false, mode: "default", model: "haiku", extraAddDirs: [work] }), work, toSpawnEnv(buildChatEnv()));
  /** Answers every permission request this test does not expect with a deny, so nothing unplanned ever runs. */
  const denyUnexpected: RequestHandler = (r) => {
    requests.push(r);
    return encodeDeny(r.requestId, "contract test: not expected");
  };
  const noDiagnostics = (child: LiveChild): void => expect(diagnostics(child.events), "lines the parser does not know").toEqual([]);

  beforeAll(async () => {
    const found = resolveClaudeExecutable();
    if (!found.ok) throw new Error(`live test needs the claude CLI: ${found.reason}`);
    exe = found.file;
    work = realpathSync(mkdtempSync(path.join(os.tmpdir(), "chat-contract-")));
    mkdirSync(path.join(work, ".claude", "commands"), { recursive: true });
    writeFileSync(path.join(work, ".claude", "commands", "chat-contract-ping.md"), "Reply with exactly the single word PONGCMD and nothing else.\n");
    main = spawnChild(sessionId, "chat contract test");
    // Unit 3b (E-17): the whole contract below runs with the `initialize` request in place, as the engine sends it right after the spawn.
    // The answer is awaited here so it can never land inside a recorded step; it is read for nothing but its success.
    main.send(encodeInitialize("contract-init"));
    expect((await main.controlResponse("contract-init", 60_000)).ok, "the initialize request is answered").toBe(true);
  }, 90_000);

  afterAll(() => {
    main?.kill();
    const dir = process.env.SHIPWRIGHT_CHAT_RECORD_FIXTURES;
    if (dir && recorded.size > 0) {
      const sanitize = createSanitizer({ workDirs: [work], otherDirs: [os.tmpdir(), os.homedir()], redactWords: os.userInfo().username.split(/(?=[A-Z])|[^A-Za-z0-9]+/) });
      mkdirSync(dir, { recursive: true });
      for (const [name, lines] of recorded) {
        const clean = lines.map(sanitize).filter((l): l is string => l !== null);
        writeFileSync(path.join(dir, `${name}.stream.txt`), `${clean.join("\n")}\n`);
      }
    }
    // Best effort: on Windows the killed child can still hold the folder for a moment.
    try {
      if (work !== "") rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      /* the OS temp cleaner removes it later */
    }
  });

  it("step 1: every fixed flag of E-1 is accepted and turn 1 answers with init, text and result", async () => { // @covers FR-01.86
    const from = main.lines.length;
    const events = await main.turn("turn 1", encodeUserMessage("Reply with the single word ok and nothing else."), denyUnexpected, undefined, TURN_MS);
    const init = initOf(events);
    expect(init, "system/init").toBeDefined();
    expect(init?.permissionMode).toBe("default");
    expect(init?.sessionId).toBe(sessionId);
    expect(typeof init?.model).toBe("string");
    expect(resultOf(events).subtype).toBe("success");
    expect(assistantText(events)).toMatch(/ok/i);
    expect(events.some((e) => e.kind === "stream" && e.event.type === "content_block_delta"), "partial text deltas").toBe(true);
    record("turn-text", main, from);
    noDiagnostics(main);
  }, TURN_MS + 10_000);

  it.skipIf(process.platform !== "win32")("step 1b: the child's session registration gives its start time as a Windows FILETIME", async () => { // @covers FR-01.86
    // The reconnect after a restart compares it with the process's own start time; another shape counts as "held".
    const entry = JSON.parse(readFileSync(path.join(CLAUDE_SESSIONS_DIR, `${main.pid}.json`), "utf8")) as { procStart?: unknown };
    expect(entry.procStart).toMatch(/^\d{17,19}$/);
    expect(await processStartTime(main.pid!)).toBe(entry.procStart); // to the last digit: a rounded value would not compare
  });

  it("step 2: two turns in one process (a second init and result, same session)", async () => { // @covers FR-01.86
    const events = await main.turn("turn 2", encodeUserMessage("Reply with the single word ok and nothing else."), denyUnexpected, undefined, TURN_MS);
    expect(main.exit, "the process is still alive").toBeNull();
    expect(initOf(events)?.sessionId).toBe(sessionId);
    expect(resultOf(events).subtype).toBe("success");
    expect(assistantText(events)).toMatch(/ok/i);
  }, TURN_MS + 10_000);

  it("step 3: a can_use_tool request for Write answered allow writes the file", async () => { // @covers FR-01.86
    const from = main.lines.length;
    let asked: Request | undefined;
    const events = await main.turn("permission allow", encodeUserMessage("Create a file hello.txt in the current folder containing exactly: hi. Use the Write tool."), (r) => {
      if (r.toolName === "Write" && asked === undefined) {
        asked = r;
        return encodeAllow(r.requestId, r.input);
      }
      return denyUnexpected(r);
    }, undefined, TURN_MS);
    expect(asked, "a can_use_tool request for Write").toBeDefined();
    expect(Object.keys(asked?.input ?? {})).toContain("file_path");
    expect(typeof asked?.requestId).toBe("string");
    expect(resultOf(events).subtype).toBe("success");
    expect(readFileSync(path.join(work, "hello.txt"), "utf8").trim()).toBe("hi");
    record("permission-allow", main, from);
  }, TURN_MS + 10_000);

  it("step 4: a can_use_tool request answered deny keeps the file from being written", async () => { // @covers FR-01.86
    const from = main.lines.length;
    let asked = false;
    await main.turn("permission deny", encodeUserMessage("Create a file nope.txt in the current folder containing: no. Use the Write tool."), (r) => {
      if (r.toolName === "Write") asked = true;
      return encodeDeny(r.requestId, "The user denied this tool call.");
    }, undefined, TURN_MS);
    expect(asked, "a can_use_tool request for Write").toBe(true);
    expect(existsSync(path.join(work, "nope.txt"))).toBe(false);
    record("permission-deny", main, from);
  }, TURN_MS + 10_000);

  it("step 5: AskUserQuestion arrives as can_use_tool and is answered through updatedInput", async () => { // @covers FR-01.86
    const from = main.lines.length;
    let asked: Request | undefined;
    let chosen = "";
    const events = await main.turn("AskUserQuestion", encodeUserMessage("Ask me with the AskUserQuestion tool which of three colours I prefer (red, green, blue; write the question and options in English), then tell me my choice in one sentence."), (r) => {
      if (r.toolName !== "AskUserQuestion") return denyUnexpected(r);
      asked = r;
      const questions = r.input.questions as { question: string; options: { label: string }[] }[];
      const answers: Record<string, string> = {};
      for (const q of questions) answers[q.question] = (chosen = q.options[1]?.label ?? "green");
      return encodeAllow(r.requestId, { questions, answers });
    }, undefined, TURN_MS);
    expect(asked, "a can_use_tool request for AskUserQuestion").toBeDefined();
    expect(Array.isArray(asked?.input.questions)).toBe(true);
    expect(resultOf(events).subtype).toBe("success");
    const toolResults = events.flatMap((e) => (e.kind === "user_replay" ? e.toolResults : []));
    expect(toolResults.map((t) => t.content).join("\n"), "the tool_result carries the chosen answer").toContain(chosen);
    record("ask-user-question", main, from);
  }, TURN_MS + 10_000);

  it("step 6: interrupt ends the running turn with error_during_execution and the process stays usable", async () => { // @covers FR-01.86
    const from = main.lines.length;
    let deltas = 0;
    let sent = false;
    const events = await main.turn("interrupt", encodeUserMessage("Count from 1 to 300 separated by spaces, no other text."), denyUnexpected, (ev: CliEvent) => {
      if (ev.kind === "stream" && ev.event.type === "content_block_delta" && ++deltas === 6 && !sent) {
        sent = true;
        main.send(encodeInterrupt("contract-int-1"));
      }
    }, TURN_MS);
    expect(sent, "enough deltas arrived to interrupt").toBe(true);
    expect(resultOf(events).subtype).toBe("error_during_execution");
    expect(main.exit, "the process is still alive").toBeNull();
    record("interrupt", main, from);
    const again = await main.turn("after interrupt", encodeUserMessage("Reply with exactly the word alive and nothing else."), denyUnexpected, undefined, TURN_MS);
    expect(assistantText(again)).toMatch(/alive/i);
  }, 2 * TURN_MS + 10_000);

  it("step 6b: an interrupt while a request is open withdraws it (control_cancel_request) before the turn ends", async () => { // @covers FR-01.86
    const from = main.lines.length;
    let asked = "";
    const events = await main.turn("interrupt while asking", encodeUserMessage("Use the Write tool to create a file named open.txt with the content hi."), () => null, (ev: CliEvent) => {
      if (ev.kind === "permission_request" && asked === "") {
        asked = ev.requestId;
        main.send(encodeInterrupt("contract-int-2"));
      }
    }, TURN_MS);
    expect(asked, "a request was open").not.toBe("");
    expect(events).toContainEqual({ kind: "request_withdrawn", requestId: asked });
    expect(existsSync(path.join(work, "open.txt"))).toBe(false);
    record("interrupt-open-request", main, from);
  }, TURN_MS + 10_000);

  it("step 7: set_permission_mode is confirmed by a success control_response and by the next init", async () => { // @covers FR-01.86
    const from = main.lines.length;
    main.send(encodeSetPermissionMode("contract-pm-1", "acceptEdits"));
    const events = await main.turn("set_permission_mode turn", encodeUserMessage("Reply with exactly the word ok7 and nothing else."), denyUnexpected, undefined, TURN_MS);
    const confirm = main.events.slice(from).find((e) => e.kind === "control_response" && e.requestId === "contract-pm-1");
    expect(confirm, "a control_response for the request").toBeDefined();
    expect(confirm?.kind === "control_response" && confirm.ok).toBe(true);
    expect(initOf(events)?.permissionMode).toBe("acceptEdits");
    // The remaining modes the engine offers are confirmed the same way, without a turn.
    for (const mode of ["auto", "default"]) {
      main.send(encodeSetPermissionMode(`contract-pm-${mode}`, mode));
      const r = await main.controlResponse(`contract-pm-${mode}`);
      expect(r.ok && r.response?.mode, `set_permission_mode ${mode}`).toBe(mode);
    }
    record("set-permission-mode", main, from);
  }, TURN_MS + 10_000);

  it("step 8: set_model is confirmed by a success control_response and by the next init", async () => { // @covers FR-01.86
    const from = main.lines.length;
    main.send(encodeSetModel("contract-sm-1", "sonnet"));
    const events = await main.turn("set_model turn", encodeUserMessage("Reply with exactly the word ok8 and nothing else."), denyUnexpected, undefined, TURN_MS);
    const confirm = main.events.slice(from).find((e) => e.kind === "control_response" && e.requestId === "contract-sm-1");
    expect(confirm?.kind === "control_response" && confirm.ok, "a success control_response").toBe(true);
    expect(initOf(events)?.model ?? "").toMatch(/sonnet/i);
    record("set-model", main, from);
  }, TURN_MS + 10_000);

  it("step 9: plan mode arrives as ExitPlanMode through can_use_tool and plan approval is an allow", async () => { // @covers FR-01.86
    const from = main.lines.length;
    main.send(encodeSetPermissionMode("contract-pm-2", "plan"));
    let plan: Request | undefined;
    await main.turn("plan approval", encodeUserMessage("Make a one-step plan to create a file plan.txt in the current folder containing the word x, and present it with the ExitPlanMode tool."), (r) => {
      if (r.toolName === "ExitPlanMode" && plan === undefined) {
        plan = r;
        return encodeAllow(r.requestId, r.input);
      }
      return denyUnexpected(r); // after approval the CLI may start to implement: nothing else is allowed to run
    }, undefined, TURN_MS);
    expect(plan, "a can_use_tool request for ExitPlanMode").toBeDefined();
    expect(typeof plan?.input.plan).toBe("string");
    record("plan-approval", main, from);
  }, TURN_MS + 10_000);

  it("step 10: a slash command sent as the first user message is executed as a command", async () => { // @covers FR-01.86
    const slash = spawnChild(randomUUID(), "chat contract slash");
    try {
      slash.send(encodeInitialize("slash-init")); // as the manager does: initialize first, the message right behind it, no waiting for the answer
      const events = await slash.turn("slash command", encodeUserMessage("/chat-contract-ping"), denyUnexpected, undefined, TURN_MS);
      expect(resultOf(events).subtype).toBe("success");
      expect(assistantText(events), "the command's own instruction was followed").toMatch(/PONGCMD/);
      expect((await slash.controlResponse("slash-init", 60_000)).ok, "the initialize answer still arrives").toBe(true);
      record("slash-command", slash, 0);
    } finally {
      slash.kill();
    }
  }, TURN_MS + 10_000);

  it("step 10b: a plugin-namespaced command with an argument and a one-line brief in one message is executed as a command", async () => { // @covers FR-01.86
    // A throwaway plugin (the production mechanism: --plugin-dir) in the empty temp folder. The command only
    // asks for a fixed marker word, so nothing outside the folder can be touched.
    const plugin = path.join(work, "ctplug");
    mkdirSync(path.join(plugin, ".claude-plugin"), { recursive: true });
    mkdirSync(path.join(plugin, "commands"), { recursive: true });
    writeFileSync(path.join(plugin, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "ctplug", description: "chat contract test plugin", version: "0.0.1" }));
    writeFileSync(path.join(plugin, "commands", "mark.md"), "---\ndescription: chat contract marker\nargument-hint: <flag> <brief>\n---\nReply with exactly the single word NAMESPACEDCMD followed by the arguments you received: $ARGUMENTS. No tools.\n");
    const slash = spawnChild(randomUUID(), "chat contract namespaced", [plugin]);
    try {
      slash.send(encodeInitialize("slash-init-ns")); // initialize first, the message right behind it
      const events = await slash.turn("namespaced slash command", encodeUserMessage("/ctplug:mark --auto Fix the widget label in one line"), denyUnexpected, undefined, TURN_MS);
      expect(resultOf(events).subtype).toBe("success");
      const text = assistantText(events);
      expect(text, "the command's own instruction was followed").toMatch(/NAMESPACEDCMD/);
      expect(text, "the argument and the brief reached the command").toMatch(/--auto/);
      expect(text).toMatch(/widget label/);
      expect((await slash.controlResponse("slash-init-ns", 60_000)).ok, "the initialize answer still arrives").toBe(true);
      record("slash-command-namespaced", slash, 0);
    } finally {
      slash.kill();
    }
  }, TURN_MS + 10_000);

  it("step 10c: an agent started by Claude reports task lines that parse, and the tool result carries what it returned", async () => { // @covers FR-01.86
    const child = spawnChild(randomUUID(), "chat contract agent");
    try {
      const events = await child.turn("agent task", encodeUserMessage("Use the Agent tool exactly once to start a sub-agent whose only job is to reply with the single word ok. When it has answered, reply with the single word done."), (r) => {
        if (r.toolName === "Agent" || r.toolName === "Task") return encodeAllow(r.requestId, r.input);
        return denyUnexpected(r);
      }, undefined, TURN_MS);
      const tasks = child.events.filter((e): e is Extract<CliEvent, { kind: "task" }> => e.kind === "task");
      expect(resultOf(events).subtype).toBe("success");
      expect(tasks.some((t) => t.phase === "started" && t.toolUseId !== null && t.patch.type === "agent"), "a task_started line for an agent with its tool_use_id").toBe(true);
      expect(tasks.some((t) => t.phase === "notification" || t.phase === "updated"), "a task_notification or task_updated line").toBe(true);
      noDiagnostics(child);
      record("agent-task", child, 0);
    } finally {
      child.kill();
    }
  }, TURN_MS + 10_000);

  it("step 10d: a shell left running in the background is listed by background_tasks_changed", async () => { // @covers FR-01.86
    const child = spawnChild(randomUUID(), "chat contract shell");
    try {
      await child.turn("background shell", encodeUserMessage("Start the command sleep 25 as a background shell with the Bash tool (run_in_background true). Then reply with the single word started and do nothing else."), (r) => {
        if (r.toolName === "Bash" && JSON.stringify(r.input).includes("sleep")) return encodeAllow(r.requestId, r.input);
        return denyUnexpected(r);
      }, undefined, TURN_MS);
      const lists = child.events.filter((e): e is Extract<CliEvent, { kind: "background_tasks" }> => e.kind === "background_tasks");
      expect(lists.some((l) => l.tasks.some((t) => t.type === "shell")), "a background list that names a shell").toBe(true);
      noDiagnostics(child);
      record("background-shell", child, 0);
    } finally {
      child.kill();
    }
  }, TURN_MS + 10_000);

  it("step 10e: remote_control on answers success with a claude.ai address and a bridge that connects, off answers success, and a stdin message announces no command_lifecycle", async () => { // @covers FR-01.86
    // Creates a Remote Control session for a few seconds and switches it off again. The address is checked here and never recorded or printed.
    const child = spawnChild(randomUUID(), "chat contract remote");
    try {
      child.send(encodeInitialize("rc-init"));
      expect((await child.controlResponse("rc-init", 60_000)).ok).toBe(true);
      child.send(encodeRemoteControl("rc-on", true));
      const on = await child.controlResponse("rc-on", 60_000);
      expect(on.ok, `remote_control on: ${on.error ?? ""}`).toBe(true);
      expect(/^https:\/\/claude\.ai\//.test(String(on.response?.session_url)), "the session address is https://claude.ai/... (never printed)").toBe(true);
      const connected = async (): Promise<boolean> => {
        for (let i = 0; i < 150; i++) {
          if (child.events.some((e) => e.kind === "remote_state" && e.state === "connected")) return true;
          await new Promise((r) => setTimeout(r, 200));
        }
        return false;
      };
      expect(await connected(), "a bridge_state line with state connected").toBe(true);
      const events = await child.turn("message while connected", encodeUserMessage("Reply with the single word ok and nothing else."), denyUnexpected, undefined, TURN_MS);
      expect(resultOf(events).subtype).toBe("success");
      expect(child.events.filter((e) => e.kind === "remote_command"), "a message written to stdin is not announced as a command").toEqual([]);
      // With a uuid of ours (as the engine writes every line now) the CLI announces and replays that uuid.
      const own = randomUUID();
      const tagged = await child.turn("message with a uuid", encodeUserMessage("Reply with the single word ok and nothing else.", own), denyUnexpected, undefined, TURN_MS);
      expect(tagged.flatMap((e) => (e.kind === "remote_command" && e.uuid === own ? [e.state] : [])), "command_lifecycle for our uuid").toEqual(expect.arrayContaining(["queued", "started"]));
      expect(tagged.some((e) => e.kind === "user_replay" && e.isReplay === true && e.uuid === own), "the replay carries our uuid").toBe(true);
      child.send(encodeRemoteControl("rc-off", false));
      expect((await child.controlResponse("rc-off", 60_000)).ok, "remote_control off").toBe(true);
      noDiagnostics(child);
    } finally {
      child.kill();
    }
  }, 2 * TURN_MS + 60_000);

  it("step 10f: /compact sent as a message announces the compaction with a status line and ends with the boundary (R-6)", async () => { // @covers FR-01.86
    // Two short turns, then `/compact`: the CLI prints status "compacting", then a status line without one (compact_result), then compact_boundary.
    const child = spawnChild(randomUUID(), "chat contract compact");
    try {
      await child.turn("first", encodeUserMessage("Reply with one word: red."), denyUnexpected, undefined, TURN_MS);
      await child.turn("second", encodeUserMessage("Reply with one word: blue."), denyUnexpected, undefined, TURN_MS);
      const events = await child.turn("compact", encodeUserMessage("/compact"), denyUnexpected, undefined, TURN_MS);
      const kinds = events.map((e) => (e.kind === "compaction" ? `compaction:${e.on}` : e.kind));
      expect(kinds, "a compaction line that says it started").toContain("compaction:true");
      expect(kinds.indexOf("compaction:true"), "before the boundary").toBeLessThan(kinds.indexOf("compact_boundary"));
      expect(kinds.indexOf("compact_boundary"), "the boundary is there").toBeGreaterThan(-1);
      expect(kinds.lastIndexOf("compaction:false"), "and the status without compacting follows").toBeGreaterThan(kinds.indexOf("compaction:true"));
    } finally {
      child.kill();
    }
  }, TURN_MS * 3 + 10_000);

  it("step 10g: cancel_async_message takes a waiting message back and it never runs; a started one and an unknown one answer cancelled: false", async () => { // @covers FR-01.86
    const child = spawnChild(randomUUID(), "chat contract take back");
    try {
      const [first, second] = [randomUUID(), randomUUID()];
      let asked = false;
      const events = await child.turn("running", encodeUserMessage("Write the numbers from 1 to 150, one per line, nothing else.", first), denyUnexpected, (ev: CliEvent) => {
        if (asked || ev.kind !== "stream") return;
        asked = true;
        child.send(encodeUserMessage("Reply with exactly: NEVER-RUNS", second));
        child.send(encodeCancelAsyncMessage("tb-contract-1", second));
      }, TURN_MS);
      const cancelled = await child.controlResponse("tb-contract-1", 60_000);
      expect(cancelled.ok, cancelled.error ?? "").toBe(true);
      expect(cancelled.response?.cancelled).toBe(true);
      child.send(encodeCancelAsyncMessage("tb-contract-2", first));
      expect((await child.controlResponse("tb-contract-2", 60_000)).response?.cancelled).toBe(false);
      expect(events.some((e) => e.kind === "user_replay" && e.uuid === second), "the taken back message is never replayed").toBe(false);
      noDiagnostics(child);
    } finally {
      child.kill();
    }
  }, 2 * TURN_MS + 60_000);

  it("step 11: the CLI exits on stdin EOF", async () => { // @covers FR-01.86
    main.endStdin();
    const code = await main.waitForExit(30_000);
    expect(code, "exit code on EOF").toBe(0);
  }, 40_000);
});
