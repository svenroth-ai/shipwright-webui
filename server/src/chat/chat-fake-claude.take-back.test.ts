/*
 * chat-fake-claude.take-back.test.ts — the scripted stand-in keeps a queue like the real CLI (FR-01.86, T-14): a message
 * is recorded and announced when its turn starts, carries its uuid, can be cancelled while it waits or taken mid-turn.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { encodeCancelAsyncMessage, encodeUserMessage, parseCliLine, type CliEvent } from "./chat-protocol.js";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-claude.mjs");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const live: { kill(): boolean }[] = [];
afterEach(() => { for (const c of live.splice(0)) c.kill(); });

function run(name = "A task") {
  const child = spawn(process.execPath, [FAKE, "--session-id", "11111111-2222-4333-8444-555555555555", "--name", name], { stdio: ["pipe", "pipe", "pipe"] });
  live.push(child);
  const events: CliEvent[] = [];
  let buf = "";
  child.stdout.on("data", (d: Buffer) => {
    buf += d.toString("utf8");
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) events.push(parseCliLine(l)); }
  });
  const until = async (cond: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error("timeout"); await wait(10); } };
  const send = (s: string) => child.stdin.write(s);
  const answers = () => events.flatMap((e) => (e.kind === "control_response" && e.requestId.startsWith("tb-") ? [e] : []));
  const states = (uuid: string) => events.flatMap((e) => (e.kind === "remote_command" && e.uuid === uuid ? [e.state] : []));
  const replays = () => events.flatMap((e) => (e.kind === "user_replay" && e.isReplay ? [e.uuid] : []));
  return { events, until, send, answers, states, replays };
}

describe("the stand-in's queue", () => {
  // @covers FR-01.86
  it("cancels a waiting message (it never runs), and says false for one it has started", async () => {
    const r = run();
    r.send(encodeUserMessage("step", "u-1"));
    r.send(encodeUserMessage("never", "u-2"));
    r.send(encodeUserMessage("next", "u-3"));
    await r.until(() => r.states("u-1").includes("started"));
    r.send(encodeCancelAsyncMessage("tb-a", "u-2"));
    r.send(encodeCancelAsyncMessage("tb-b", "u-1"));
    await r.until(() => r.answers().length === 2);
    expect(r.answers().map((a) => a.response?.cancelled)).toEqual([true, false]);
    expect(r.states("u-2")).toEqual(["queued", "cancelled"]);
    await r.until(() => r.states("u-3").includes("completed"), 15_000);
    expect(r.replays()).toEqual(["u-1", "u-3"]);
  }, 30_000);

  // @covers FR-01.86
  it("takes a waiting message at a tool boundary", async () => {
    const r = run();
    r.send(encodeUserMessage("pickup", "u-1"));
    r.send(encodeUserMessage("join in", "u-2"));
    await r.until(() => r.events.some((e) => e.kind === "result"), 15_000);
    expect(r.replays()).toEqual(["u-1", "u-2"]);
    expect(r.events.filter((e) => e.kind === "result")).toHaveLength(1);
  }, 30_000);

  // @covers FR-01.86
  it("answers unsupported_request with the switch, and starts a waiting message before it answers false with the late switch", async () => {
    const old = run("A [no-take-back] task");
    old.send(encodeUserMessage("step", "u-1"));
    old.send(encodeUserMessage("x", "u-2"));
    old.send(encodeCancelAsyncMessage("tb-a", "u-2"));
    await old.until(() => old.answers().length === 1);
    expect(old.answers()[0]).toMatchObject({ ok: false, errorCode: "unsupported_request" });
    const late = run("A [take-late] task");
    late.send(encodeUserMessage("step", "u-1"));
    late.send(encodeUserMessage("x", "u-2"));
    late.send(encodeCancelAsyncMessage("tb-a", "u-2"));
    await late.until(() => late.answers().length === 1);
    expect(late.answers()[0]!.response).toEqual({ cancelled: false });
    expect(late.replays()).toContain("u-2");
  }, 30_000);
});
