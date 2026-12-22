/*
 * chat-lifecycle-log.test.ts — one server log line when a chat process starts and one when it ends
 * (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-6). Never the Remote Control address, never message text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initLine } from "./chat-fake-child.js";
import { ChatManager } from "./chat-manager.js";
import { harness, sendAs } from "./chat-test-deps.js";

const SECRET = "secret words of the user";
const ADDRESS = "https://claude.ai/code/session_FIXTURE";

let out: string[] = [];
beforeEach(() => {
  out = [];
  for (const m of ["log", "warn", "error", "info"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(" ")));
});
afterEach(() => vi.restoreAllMocks());

const lines = () => out.filter((l) => l.includes("chat process")).map((l) => JSON.parse(l) as Record<string, unknown>);
function setup(sessionExists = false) {
  const h = harness();
  if (sessionExists) h.state.sessionMtime = h.state.clock - 3_600_000;
  return { h, mgr: new ChatManager(h.deps) };
}

describe("lifecycle log (R-6)", () => {
  it("names the cause at the start and the reason at the end of a stopped chat, once each", async () => { // @covers FR-01.86
    const { mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: SECRET });
    mgr.endTask("t1", "stopped");
    expect(lines()).toEqual([
      { level: "info", message: "chat process started", taskId: "t1", cause: "message" },
      { level: "info", message: "chat process ended", taskId: "t1", reason: "stopped" },
    ]);
  });

  it("gives the exit code or signal when the process ended by itself", async () => { // @covers FR-01.86
    const { h, mgr } = setup();
    await sendAs(mgr, "t1", { type: "send", text: SECRET });
    h.children[0]!.stderr.write(`${SECRET} ${ADDRESS}\n`);
    h.children[0]!.line(initLine());
    h.children[0]!.emitExit(3);
    expect(lines()[1]).toEqual({ level: "info", message: "chat process ended", taskId: "t1", reason: "process_ended", exitCode: 3, signal: null });
  });

  it("says a start without a message came from Remote Control, or from the reconnect at start", async () => { // @covers FR-01.86
    const a = setup(true);
    a.mgr.remote.set("t1", true);
    expect(await a.mgr.startForRemote("t1")).toBe(true);
    a.mgr.killAll();
    const b = setup(true);
    b.mgr.remote.set("t1", true);
    expect(await b.mgr.startForRemote("t1", { cause: "restart" })).toBe(true);
    b.mgr.killAll();
    expect(lines().map((l) => l.cause ?? l.reason)).toEqual(["remote", "server_shutdown", "restart", "server_shutdown"]);
  });

  it("never holds the Remote Control address or message text", async () => { // @covers FR-01.86
    const { h, mgr } = setup(true);
    mgr.remote.set("t1", true);
    await sendAs(mgr, "t1", { type: "send", text: SECRET });
    const child = h.children[0]!;
    const req = child.sentAll.find((m) => (m.request as { subtype?: string } | undefined)?.subtype === "remote_control")!;
    child.line({ type: "control_response", response: { subtype: "success", request_id: req.request_id, response: { session_url: ADDRESS, bridge_epoch: 1 } } });
    child.stderr.write(`cannot reach ${ADDRESS}: ${SECRET}\n`);
    await new Promise((r) => setTimeout(r, 15));
    child.emitExit(1);
    expect(lines()).toHaveLength(2);
    expect(out.join("\n")).not.toContain("claude.ai");
    expect(out.join("\n")).not.toContain(SECRET);
  });
});
