/*
 * chat-manager.refusals.test.ts — what stops a start (FR-01.86, AC-8, AC-9,
 * E-5, E-6, E-7, E-16, E-17): distinct codes, nothing spawned, plus both race windows.
 */
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { PtyStrandedError } from "../terminal/pty-create-gate.js";
import { ChatManager } from "./chat-manager.js";
import { upgradeRefusal } from "./chat-checks.js";
import { chooseCli } from "./chat-cli.js";
import { harness, sendAs } from "./chat-test-deps.js";

function setup(over = {}) {
  const h = harness(over);
  return { h, mgr: new ChatManager(h.deps) };
}
const send = (mgr: ChatManager) => sendAs(mgr, "t1", { type: "send", text: "hi" });

describe("refusals without a spawn (AC-9)", () => {
  it("an unknown task", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    expect((await sendAs(mgr, "nope", { type: "send", text: "x" }))?.code).toBe("task_not_found");
    expect(h.children).toHaveLength(0);
  });

  it("an assistant's task", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    h.state.verdict = "assistant";
    expect((await send(mgr))?.code).toBe("assistant_task");
    expect(h.children).toHaveLength(0);
  });

  it("a Codextender task", async () => { // @covers FR-01.86
    const { h, mgr } = setup({ runtime: "codex", codexIntegrationMode: "codextender" });
    expect((await send(mgr))?.code).toBe("codex_task");
    expect(h.children).toHaveLength(0);
  });

  it("a task in state done", async () => { // @covers FR-01.86
    const { h, mgr } = setup({ state: "done" });
    expect((await send(mgr))?.code).toBe("task_done");
    expect(h.children).toHaveLength(0);
  });

  it("a folder Claude has not been trusted in, also at upgrade time (E-9, E-16)", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    h.state.trusted = false;
    expect((await send(mgr))?.code).toBe("folder_not_trusted");
    expect(upgradeRefusal(h.deps, "t1")?.code).toBe("folder_not_trusted");
    expect(upgradeRefusal(h.deps, "zzz")?.code).toBe("task_not_found");
    expect(h.children).toHaveLength(0);
  });

  it("a cwd that does not exist", async () => { // @covers FR-01.86
    const { h } = setup({ cwd: "C:/definitely/not/here-123" });
    expect(upgradeRefusal(h.deps, "t1")?.code).toBe("task_cwd_unresolvable");
  });

  it("a CLI below the verified minimum is chat_cli_unsupported; a different one starts with a notice (E-17)", async () => { // @covers FR-01.86
    const old = setup();
    old.h.state.cli = { ok: true, file: "claude", prefix: [], version: { raw: "2.0.1 (Claude Code)", parsed: { major: 2, minor: 0, patch: 1 } } as never };
    expect((await send(old.mgr))?.code).toBe("chat_cli_unsupported");
    const newer = setup();
    newer.h.state.cli = { ok: true, file: "claude", prefix: [], version: { raw: "2.1.354 (Claude Code)", parsed: { major: 2, minor: 1, patch: 354 } } as never };
    expect(await send(newer.mgr)).toBeNull();
    expect(JSON.stringify(newer.mgr.sessionOf("t1")?.items)).toContain("not been verified");
  });

  it("no CLI at all is cli_not_found", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    h.state.cli = { ok: false, reason: "not installed" };
    expect((await send(mgr))?.code).toBe("cli_not_found");
  });

  it("a session written to by someone else within 30 s is session_maybe_live_elsewhere; an older one is fine (E-7)", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    h.state.sessionMtime = h.state.clock - 5_000;
    expect((await send(mgr))?.code).toBe("session_maybe_live_elsewhere");
    h.state.sessionMtime = h.state.clock - 31_000;
    expect(await send(mgr)).toBeNull();
  });

  it("the session our own, exited child wrote is not 'live elsewhere' while the file is unchanged since its exit (E-7)", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    expect(await send(mgr)).toBeNull();
    h.state.clock += 1_000;
    h.state.sessionMtime = h.state.clock - 500; // our child wrote just before it exited
    h.children[0]?.emitExit(0);
    h.state.clock += 500;
    expect(await send(mgr)).toBeNull();
    expect(h.children).toHaveLength(2);
  });

  it("a write after our child's exit makes the session 'live elsewhere' (E-7)", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    expect(await send(mgr)).toBeNull();
    h.state.clock += 1_000;
    h.state.sessionMtime = h.state.clock - 500;
    h.children[0]?.emitExit(0);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));
    h.state.clock += 500;
    h.state.sessionMtime = h.state.clock - 100; // a recent write that is not ours: mtime moved
    expect((await send(mgr))?.code).toBe("session_maybe_live_elsewhere");
    h.state.sessionMtime = h.state.clock - 500;
    h.state.sessionSize += 10; // same mtime, a different size: still not ours
    expect((await send(mgr))?.code).toBe("session_maybe_live_elsewhere");
    expect(h.children).toHaveLength(1);
  });

  it("a spawn that throws is spawn_failed and leaves the task startable", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    const real = h.deps.spawn;
    (h.deps as { spawn: typeof real }).spawn = () => { throw new Error("EACCES"); };
    expect((await send(mgr))?.code).toBe("spawn_failed");
    expect(mgr.isLive("t1")).toBe(false);
    (h.deps as { spawn: typeof real }).spawn = real;
    expect(await send(mgr)).toBeNull();
  });
});

describe("one writer per session (AC-8, E-5, E-6)", () => {
  it("a terminal that exists, is stopping, or may be stranded refuses chat with terminal_session_running", async () => { // @covers FR-01.86
    const a = setup();
    a.h.pty.has.add("t1");
    expect((await send(a.mgr))?.code).toBe("terminal_session_running");
    const b = setup();
    b.h.pty.stopping.set("t1", 1);
    expect((await send(b.mgr))?.code).toBe("terminal_session_running");
    const c = setup();
    c.h.pty.preflight = async () => { throw new PtyStrandedError("t1"); };
    expect((await send(c.mgr))?.code).toBe("terminal_session_running");
    for (const s of [a, b, c]) expect(s.h.children).toHaveLength(0);
  });

  it("race window 1: isLive is true the moment a start begins, before any await finishes", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    let seenDuringPreflight: boolean | null = null;
    h.pty.preflight = async () => { seenDuringPreflight = mgr.isLive("t1"); };
    const p = send(mgr);
    expect(mgr.isLive("t1")).toBe(true); // synchronously after the call, no tick yet
    await p;
    expect(seenDuringPreflight).toBe(true);
  });

  it("race window 2: a terminal that appears during the last await stops the spawn", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    h.pty.preflight = async () => { await Promise.resolve(); };
    const original = h.deps.findSession;
    (h.deps as { findSession: typeof original }).findSession = async (u) => { const r = await original(u); h.pty.has.add("t1"); return r; };
    expect((await send(mgr))?.code).toBe("terminal_session_running");
    expect(h.children).toHaveLength(0);
    expect(mgr.isLive("t1")).toBe(false);
  });

  it("isLive stays true until the child's exit event, not until the kill is sent (E-6)", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await send(mgr);
    const child = h.children[0]!;
    const kill = child.kill.bind(child);
    child.kill = () => { child.killed = true; return true; }; // the kill is requested, the process is not gone yet
    void kill;
    mgr.endTask("t1", "task_closed");
    expect(mgr.isLive("t1")).toBe(true);
    child.emitExit(null, "SIGKILL");
    expect(mgr.isLive("t1")).toBe(false);
  });
});

describe("the test seam for the CLI (E-18)", () => {
  const script = new URL("./fixtures/fake-claude.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const value = JSON.stringify([process.execPath, script]);
  const warn: string[] = [];
  const view = (env: Record<string, string>, host = "127.0.0.1") => ({ env: env as NodeJS.ProcessEnv, host, warn: (m: string) => void warn.push(m) });

  it("is honoured only on an isolated loopback stack with a script inside the fixtures folder", () => { // @covers FR-01.86
    const ok = chooseCli(view({ SHIPWRIGHT_CHAT_CLI_OVERRIDE: value, SHIPWRIGHT_E2E_ISOLATED: "1" }));
    expect(ok).toMatchObject({ ok: true, file: process.execPath });
  });

  it("is ignored with a warning when the program is not the running node binary", () => { // @covers FR-01.86
    warn.length = 0;
    for (const program of ["/bin/sh", "claude", path.join(os.tmpdir(), "evil.exe")]) {
      const got = chooseCli(view({ SHIPWRIGHT_CHAT_CLI_OVERRIDE: JSON.stringify([program, script]), SHIPWRIGHT_E2E_ISOLATED: "1" }));
      expect(got.ok && got.file === program).toBe(false);
    }
    expect(warn).toHaveLength(3);
    expect(warn.every((w) => w.includes("not the running node binary"))).toBe(true);
  });

  it("is ignored with a warning otherwise", () => { // @covers FR-01.86
    warn.length = 0;
    const base = { SHIPWRIGHT_CHAT_CLI_OVERRIDE: value };
    chooseCli(view({ ...base }));
    chooseCli(view({ ...base, SHIPWRIGHT_E2E_ISOLATED: "1" }, "0.0.0.0"));
    chooseCli(view({ SHIPWRIGHT_CHAT_CLI_OVERRIDE: JSON.stringify([process.execPath, "/etc/passwd"]), SHIPWRIGHT_E2E_ISOLATED: "1" }));
    chooseCli(view({ SHIPWRIGHT_CHAT_CLI_OVERRIDE: "not json", SHIPWRIGHT_E2E_ISOLATED: "1" }));
    expect(warn).toHaveLength(4);
    expect(warn.every((w) => w.includes("ignored"))).toBe(true);
  });
});
