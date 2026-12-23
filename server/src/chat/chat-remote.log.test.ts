/*
 * chat-remote.log.test.ts — one log line per change of a chat's Remote Control state (FR-01.86).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseCliLine, type CliEvent } from "./chat-protocol.js";
import { ChatRemote, REMOTE_WAIT_MS } from "./chat-remote.js";

const URL_OK = "https://claude.ai/code/session_FIXTURE";

function setup(setting = false) {
  const clock = { t: Date.UTC(2026, 11, 23, 10, 0, 0) };
  const lines: string[] = [];
  const remote = new ChatRemote(() => clock.t, (l) => void lines.push(l));
  remote.noteSetting(setting);
  const written: Array<{ request_id: string }> = [];
  const write = (line: string) => void written.push(JSON.parse(line) as { request_id: string });
  const id = () => written[written.length - 1]!.request_id;
  const ok = (): CliEvent => parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id(), response: { session_url: URL_OK, bridge_epoch: 1 } } }));
  const no = (error: string): CliEvent => parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: id(), error } }));
  const bridge = (state: string): CliEvent => parseCliLine(JSON.stringify({ type: "system", subtype: "bridge_state", state, bridge_epoch: 1 }));
  /** The changes logged since the last call, as "task from>to". */
  const took = () => lines.splice(0).map((l) => { const e = JSON.parse(l) as { taskId: string; from: string; to: string }; return `${e.taskId} ${e.from}>${e.to}`; });
  const connect = () => { remote.attach("t1", write); remote.set("t1", true); remote.handle("t1", ok()); remote.handle("t1", bridge("connected")); };
  return { clock, lines, remote, write, ok, no, bridge, took, connect };
}

afterEach(() => vi.restoreAllMocks());

describe("ChatRemote: the server log of state changes", () => {
  // @covers FR-01.86
  it("writes one line with exactly the time, the task and both states", () => {
    const s = setup();
    s.remote.set("t1", true);
    expect(s.lines).toHaveLength(1);
    expect(JSON.parse(s.lines[0]!)).toEqual({ level: "info", message: "chat remote control state", at: "2026-12-23T10:00:00.000Z", taskId: "t1", from: "off", to: "waiting" });
  });

  // @covers FR-01.86
  it("uses console.log when no writer is given", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    new ChatRemote(() => 0).set("t1", true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("logs connecting, connected, a dropped bridge, and off again", () => {
    const s = setup();
    s.remote.attach("t1", s.write);
    expect(s.took()).toEqual([]); // a record that appears in state off is no change
    s.remote.set("t1", true);
    expect(s.took()).toEqual(["t1 off>connecting"]);
    s.remote.handle("t1", s.ok());
    expect(s.took()).toEqual([]);
    s.remote.handle("t1", s.bridge("connected"));
    expect(s.took()).toEqual(["t1 connecting>connected"]);
    s.remote.handle("t1", s.bridge("connected"));
    s.remote.set("t1", true);
    s.remote.view("t1");
    s.remote.sweep();
    expect(s.took()).toEqual([]);
    s.remote.handle("t1", s.bridge("reconnecting"));
    expect(s.took()).toEqual(["t1 connected>connecting"]);
    s.remote.set("t1", false);
    expect(s.took()).toEqual(["t1 connecting>off"]);
    s.remote.handle("t1", s.ok());
    expect(s.took()).toEqual([]);
    s.remote.handle("t1", s.bridge("connected")); // the CLI still reports a live connection
    expect(s.took()).toEqual(["t1 off>failed"]);
  });

  // @covers FR-01.86
  it("logs a refusal without any of the CLI's text", () => {
    const s = setup(true);
    s.remote.attach("t1", s.write);
    expect(s.took()).toEqual(["t1 off>connecting"]);
    s.remote.handle("t1", s.no(`not allowed for ${URL_OK}`));
    expect(s.lines.join("\n")).not.toMatch(/https|claude\.ai|not allowed|detail|epoch|rc-/);
    expect(s.took()).toEqual(["t1 connecting>failed"]);
  });

  // @covers FR-01.86
  it.each(["view", "sweep"] as const)("logs the lazy timeout once, noticed by %s", (how) => {
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.took();
    s.clock.t += REMOTE_WAIT_MS;
    const read = () => { if (how === "view") s.remote.view("t1"); else s.remote.sweep(); };
    read();
    read();
    expect(s.took()).toEqual(["t1 connecting>failed"]);
  });

  // @covers FR-01.86
  it("logs an unconfirmed switch-off and a request that could not be written", () => {
    const s = setup();
    s.connect();
    s.remote.set("t1", false);
    s.took();
    s.clock.t += REMOTE_WAIT_MS;
    s.remote.view("t1");
    expect(s.took()).toEqual(["t1 off>failed"]);
    s.remote.attach("t2", () => { throw new Error("gone"); });
    s.remote.set("t2", true);
    expect(s.took()).toEqual(["t2 off>failed"]);
  });

  // @covers FR-01.86
  it("logs a process exit: waiting with a wish, off when the record goes", () => {
    const own = setup();
    own.connect();
    own.took();
    own.remote.onExit("t1");
    expect(own.took()).toEqual(["t1 connected>waiting"]);
    const bySetting = setup(true);
    bySetting.remote.attach("t1", bySetting.write);
    bySetting.took();
    bySetting.remote.onExit("t1");
    bySetting.remote.onExit("t1");
    expect(bySetting.took()).toEqual(["t1 connecting>off"]);
  });

  // @covers FR-01.86
  it("logs off when a task is taken away or the chat view is left", () => {
    const s = setup();
    s.connect();
    s.remote.set("t2", true);
    s.took();
    s.remote.endTask("t1", "idle_timeout");
    expect(s.took()).toEqual([]);
    s.remote.endTask("t1", "task_closed");
    expect(s.took()).toEqual(["t1 connected>off"]);
    s.remote.dropAll();
    s.remote.dropAll();
    expect(s.took()).toEqual(["t2 waiting>off"]);
  });

  // @covers FR-01.86
  it("logs what a saved setting changes, one line per chat", () => {
    const s = setup();
    s.remote.set("t1", true); // waiting, no process
    s.remote.attach("t2", s.write);
    s.took();
    s.remote.settingSaved(true);
    expect(s.took().sort()).toEqual(["t1 waiting>off", "t2 off>connecting"]);
    s.remote.settingSaved(false);
    expect(s.took()).toEqual(["t2 connecting>off"]);
  });
});
