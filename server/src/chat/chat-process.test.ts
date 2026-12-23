/*
 * chat-process.test.ts — pipes and process handling (FR-01.86, E-13, E-14,
 * AC-10, AC-12): line splitting across chunk and multi-byte boundaries, stdin
 * ordering and drain, exit handling, pipe errors that must not crash the server,
 * the stdout line cap, a real child through the scripted stand-in.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";

import { FakeChatChild, fakeSpawn } from "./chat-fake-child.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { ChatProcess, realSpawn, type ChatProcessHandlers } from "./chat-process.js";
import { encodeUserMessage, parseCliLine } from "./chat-protocol.js";
import { ChatRefusal } from "./chat-types.js";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-claude.mjs");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error("timeout"); await wait(10); } };

function harness() {
  const lines: string[] = [];
  const oversize: number[] = [];
  const exits: { code: number | null; stderrTail: string }[] = [];
  const faults: Error[] = [];
  const h: ChatProcessHandlers = { onLine: (l) => lines.push(l), onOversize: (b) => oversize.push(b), onExit: (i) => exits.push(i), onFault: (e) => faults.push(e) };
  const { spawn, children } = fakeSpawn();
  const proc = new ChatProcess(spawn, "claude", ["-p"], { cwd: "/w", env: {} }, h);
  return { proc, child: children[0] as FakeChatChild, lines, oversize, exits, faults };
}

describe("a spawn that fails asynchronously (AC-10)", () => {
  it("an error without an exit finishes the process so the session is released", () => { // @covers FR-01.86
    const { proc, child, exits, faults } = harness();
    child.emit("error", new Error("spawn ENOENT"));
    expect(faults).toHaveLength(1);
    expect(exits).toHaveLength(1);
    expect(proc.hasExited).toBe(true);
    child.emitExit(null); // a late exit does not report twice
    expect(exits).toHaveLength(1);
  });

  it("an error of a child that did start keeps the exit-based release", () => { // @covers FR-01.86
    const { proc, child, exits, faults } = harness();
    child.pid = 4242;
    child.emit("error", new Error("write EPIPE"));
    expect(faults).toHaveLength(1);
    expect(exits).toHaveLength(0);
    expect(proc.hasExited).toBe(false);
    child.emitExit(1);
    expect(exits).toHaveLength(1);
  });
});

describe("the end waits for stdout to be read", () => {
  it("a line that arrives after `exit` is delivered before the exit is reported", async () => { // @covers FR-01.86
    const { proc, child, lines, exits } = harness();
    child.emit("exit", 1, null);
    child.stdout.write('{"late":1}\n');
    await wait(5);
    expect(lines).toEqual(['{"late":1}']);
    expect(exits).toHaveLength(0);
    child.emit("close", 1, null);
    expect(exits).toMatchObject([{ code: 1 }]);
    expect(proc.hasExited).toBe(true);
  });

  it("a pipe that never closes still ends, and a pipe error after `exit` is no fault", async () => { // @covers FR-01.86
    const { child, exits, faults } = harness();
    child.emit("exit", 2, null);
    child.stdin.emit("error", new Error("write EPIPE"));
    await until(() => exits.length === 1);
    expect(exits).toMatchObject([{ code: 2 }]);
    expect(faults).toHaveLength(0);
    child.emit("close", 2, null);
    expect(exits).toHaveLength(1);
  });
});

describe("stdout: split on LF (E-14)", () => {
  it("reassembles a line cut across chunks, strips a trailing CR and skips blank lines", async () => { // @covers FR-01.86
    const { child, lines } = harness();
    child.stdout.write('{"a":');
    child.stdout.write('1}\r\n\n{"b":2}\n{"c"');
    child.stdout.write(":3}\n");
    await until(() => lines.length === 3);
    expect(lines).toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
  });

  it("decodes a multi-byte character split across two chunks", async () => { // @covers FR-01.86
    const { child, lines } = harness();
    const bytes = Buffer.from('{"t":"grüße 😀"}\n', "utf8");
    const cut = bytes.indexOf(0xf0) + 2; // inside the 4-byte emoji
    child.stdout.write(bytes.subarray(0, cut));
    await wait(5);
    child.stdout.write(bytes.subarray(cut));
    await until(() => lines.length === 1);
    expect(JSON.parse(lines[0] as string).t).toBe("grüße 😀");
  });

  it("an oversize line becomes a diagnostic callback and the reader resyncs at the next newline (E-13)", async () => { // @covers FR-01.86
    const { child, lines, oversize } = harness();
    const big = "x".repeat(CHAT_LIMITS.stdoutLineBytes + 10);
    child.stdout.write(big.slice(0, 2_000_000));
    child.stdout.write(big.slice(2_000_000));
    child.stdout.write('tail\n{"ok":1}\n');
    await until(() => lines.length === 1);
    expect(oversize.length).toBeGreaterThanOrEqual(1);
    expect(lines).toEqual(['{"ok":1}']);
  });

  it("keeps only the last 16 KiB of stderr for the exit report", async () => { // @covers FR-01.86
    const { child, exits } = harness();
    child.stderr.write("word ".repeat(8_000));
    await wait(20);
    child.emitExit(1);
    const tail = exits[0]?.stderrTail ?? "";
    expect(tail.length).toBeLessThanOrEqual(CHAT_LIMITS.stderrBytes);
    expect(tail.length).toBeGreaterThan(CHAT_LIMITS.stderrBytes - 10);
    expect(tail.startsWith("word")).toBe(true); // starts at a word, never in the middle of one
  });

  it("a window cut inside an address hands on nothing of that address; a window that was not cut is whole", async () => { // @covers FR-01.86
    const a = harness();
    a.child.stderr.write(`${"x".repeat(CHAT_LIMITS.stderrBytes - 30)}https://claude.ai/code/session_SECRET${"A".repeat(40)} end\n`);
    await wait(20);
    a.child.emitExit(1);
    expect(a.exits[0]?.stderrTail).not.toMatch(/SECRET|claude\.ai|AAAA/);
    const b = harness();
    b.child.stderr.write("short line without a cut\n");
    await wait(20);
    b.child.emitExit(1);
    expect(b.exits[0]?.stderrTail).toBe("short line without a cut\n");
  });
});

describe("stdin (E-14)", () => {
  it("writes lines in order and queues them behind drain", async () => { // @covers FR-01.86
    const { proc, child } = harness();
    child.holdWrites = true;
    for (const t of ["one", "two", "three"]) proc.write(encodeUserMessage(t));
    await wait(10);
    expect(child.written).toHaveLength(1); // the first write is outstanding, the rest wait for drain
    child.releaseWrites();
    await until(() => child.written.length === 3);
    expect(child.sent.map((m) => (m.message as { content: string }).content)).toEqual(["one", "two", "three"]);
  });

  it("a write after the child exited is a typed process_ended, and the exit is reported once", async () => { // @covers FR-01.86
    const { proc, child, exits } = harness();
    child.emitExit(0);
    child.emitExit(0);
    expect(exits).toHaveLength(1);
    expect(() => proc.write("x\n")).toThrow(ChatRefusal);
    try { proc.write("x\n"); } catch (e) { expect((e as ChatRefusal).code).toBe("process_ended"); }
  });

  it("a stream or child error is reported as a fault and never thrown as an uncaught exception", async () => { // @covers FR-01.86
    const { child, faults } = harness();
    child.stdin.emit("error", new Error("EPIPE"));
    child.stdout.emit("error", new Error("boom"));
    child.stderr.emit("error", new Error("boom2"));
    child.emit("error", new Error("spawn ENOENT"));
    expect(faults.map((e) => e.message)).toEqual(["EPIPE", "boom", "boom2", "spawn ENOENT"]);
  });

  it("kill is a tree kill and safe to call twice", () => { // @covers FR-01.86
    const { proc, child } = harness();
    proc.kill();
    proc.kill();
    expect(child.killed).toBe(true);
  });
});

describe("a real child process through the scripted stand-in", () => {
  function real() {
    const lines: string[] = [];
    const exits: { code: number | null }[] = [];
    const proc = new ChatProcess(realSpawn, process.execPath, [FAKE, "--permission-mode", "plan"], { cwd: process.cwd(), env: process.env }, { onLine: (l) => lines.push(l), onOversize: () => {}, onExit: (i) => exits.push(i), onFault: () => {} });
    return { proc, lines, exits };
  }

  it("runs two turns in one process, a multi-byte character cut across two writes survives, and EOF ends it with code 0", async () => { // @covers FR-01.86
    const { proc, lines, exits } = real();
    proc.write(encodeUserMessage("split"));
    await until(() => lines.some((l) => l.includes('"type":"result"')));
    const assistant = lines.map(parseCliLine).find((e) => e.kind === "assistant");
    expect(assistant).toMatchObject({ blocks: [{ type: "text", text: "grüße 😀 ok" }] });
    proc.write(encodeUserMessage("hello"));
    await until(() => lines.filter((l) => l.includes('"type":"result"')).length === 2);
    expect(lines.map(parseCliLine).filter((e) => e.kind === "init")).toHaveLength(2);
    proc.endStdin();
    await until(() => exits.length === 1);
    expect(exits[0]?.code).toBe(0);
  });

  it("reports a child that dies mid-turn with its exit code", async () => { // @covers FR-01.86
    const { proc, exits } = real();
    proc.write(encodeUserMessage("die"));
    await until(() => exits.length === 1);
    expect(exits[0]?.code).toBe(3);
    expect(() => proc.write("x\n")).toThrow(ChatRefusal);
  });

  it("kill ends a running child (process tree)", async () => { // @covers FR-01.86
    const { proc, exits } = real();
    proc.write(encodeUserMessage("long"));
    await wait(200);
    proc.kill();
    await until(() => exits.length === 1);
    expect(proc.hasExited).toBe(true);
  });
});
