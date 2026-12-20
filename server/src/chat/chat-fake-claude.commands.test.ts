/*
 * chat-fake-claude.commands.test.ts — the scripted stand-in speaks the command protocol the way the probe
 * saw the real CLI (FR-01.86, unit 3b, E-16). A real child of the stand-in, driven through the parser.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { parseCliLine, encodeInitialize, encodeUserMessage, type CliEvent } from "./chat-protocol.js";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-claude.mjs");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const live: { kill(): boolean }[] = [];
afterEach(() => { for (const c of live.splice(0)) c.kill(); });

function run(extraArgs: string[] = [], env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [FAKE, "--session-id", "11111111-2222-4333-8444-555555555555", ...extraArgs], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  live.push(child);
  const events: CliEvent[] = [];
  let buf = "";
  child.stdout.on("data", (d: Buffer) => {
    buf += d.toString("utf8");
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) events.push(parseCliLine(l)); }
  });
  const until = async (cond: () => boolean, ms = 5000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error("timeout"); await wait(10); } };
  return { child, events, until, send: (s: string) => child.stdin.write(s) };
}

describe("the stand-in's command answers", () => {
  // @covers FR-01.86
  it("answers initialize with a small fixed list: a skill, a plugin command, a project command, built-ins", async () => {
    const r = run();
    r.send(encodeInitialize("i1"));
    await r.until(() => r.events.some((e) => e.kind === "control_response"));
    const ev = r.events.find((e) => e.kind === "control_response");
    const response = ev?.kind === "control_response" ? ev.response : null;
    const names = ((response?.commands ?? []) as { name: string }[]).map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(["my-skill", "demo:review", "project-cmd", "compact", "context", "clear", "config", "rename", "doctor"]));
    expect(ev?.kind === "control_response" && ev.ok && ev.requestId).toBe("i1");
  });

  // @covers FR-01.86
  it("stays silent on initialize with the switch (task title or environment)", async () => {
    for (const r of [run(["--name", "A [no-commands] task"]), run([], { SHIPWRIGHT_CHAT_FAKE_NO_INITIALIZE: "1" })]) {
      r.send(encodeInitialize("i1"));
      r.send(encodeUserMessage("hello"));
      await r.until(() => r.events.some((e) => e.kind === "result"));
      expect(r.events.some((e) => e.kind === "control_response")).toBe(false);
    }
  });

  // @covers FR-01.86
  it("plays /context as one assistant line and a result, without an echo of the message", async () => {
    const r = run();
    r.send(encodeUserMessage("/context"));
    await r.until(() => r.events.some((e) => e.kind === "result"));
    expect(r.events.map((e) => e.kind)).toEqual(["init", "assistant", "result"]);
  });

  // @covers FR-01.86
  it("plays /compact: status lines, boundary, an unmarked summary line, the local echo, a result", async () => {
    const r = run();
    r.send(encodeUserMessage("/compact"));
    await r.until(() => r.events.some((e) => e.kind === "result"));
    const kinds = r.events.map((e) => (e.kind === "user_replay" ? `user_replay:${e.isReplay}` : e.kind === "ignored" ? e.reason : e.kind));
    expect(kinds).toEqual(["system:status", "system:status", "init", "compact_boundary", "user_replay:false", "user_replay:true", "result"]);
  });

  // @covers FR-01.86
  it("echoes a typed command in its command form, and a plain message as before", async () => {
    const r = run();
    r.send(encodeUserMessage("/my-skill topic"));
    await r.until(() => r.events.some((e) => e.kind === "result"));
    const echo = r.events.find((e) => e.kind === "user_replay");
    expect(echo?.kind === "user_replay" && echo.text).toContain("<command-message>my-skill</command-message>");
    expect(echo?.kind === "user_replay" && echo.isReplay).toBe(true);
    expect(echo?.kind === "user_replay" && echo.text).toContain("<command-args>topic</command-args>");
  });

  // @covers FR-01.86
  it("replays a message inside its own turn: a second message sent during a slow first turn is replayed only after the first result and a new start line", async () => {
    const r = run();
    r.send(encodeUserMessage("long"));
    await r.until(() => r.events.some((e) => e.kind === "user_replay"));
    r.send(encodeUserMessage("second one"));
    await r.until(() => r.events.filter((e) => e.kind === "result").length === 2, 20_000);
    const at = (pred: (e: CliEvent) => boolean) => r.events.findIndex(pred);
    const firstResult = at((e) => e.kind === "result");
    const secondReplay = at((e) => e.kind === "user_replay" && e.text === "second one");
    expect(secondReplay).toBeGreaterThan(firstResult);
    expect(r.events[firstResult + 1]?.kind).toBe("init");
    expect(r.events.slice(firstResult, secondReplay).some((e) => e.kind === "init")).toBe(true);
    expect(r.events.filter((e) => e.kind === "user_replay")).toHaveLength(2);
  }, 30_000);

  // @covers FR-01.86
  it("a typed command without arguments has no <command-args>, and a [many-commands] title advertises a long list", async () => {
    const r = run();
    r.send(encodeUserMessage("/my-skill"));
    await r.until(() => r.events.some((e) => e.kind === "result"));
    const echo = r.events.find((e) => e.kind === "user_replay");
    expect(echo?.kind === "user_replay" && echo.text).not.toContain("command-args");
    const m = run(["--name", "x [many-commands]"]);
    m.send(encodeInitialize("i1"));
    await m.until(() => m.events.some((e) => e.kind === "control_response"));
    const ev = m.events.find((e) => e.kind === "control_response");
    expect(ev?.kind === "control_response" && ((ev.response?.commands ?? []) as unknown[]).length).toBeGreaterThan(40);
  });
});
