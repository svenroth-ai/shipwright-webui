/*
 * chat-remote.test.ts — the Remote Control store and its state machine (FR-01.86, E-5, R-2 to R-6).
 * The answer and the bridge lines are shaped like the ones measured on CLI 2.1.353 (session address replaced by the fixture one).
 */
import { describe, expect, it } from "vitest";

import { parseCliLine, type CliEvent } from "./chat-protocol.js";
import { ChatRemote, REMOTE_WAIT_MS } from "./chat-remote.js";

const URL_OK = "https://claude.ai/code/session_FIXTURE";

function setup(setting = false) {
  const clock = { t: 1_000 };
  const remote = new ChatRemote(() => clock.t);
  remote.noteSetting(setting);
  const written: Record<string, unknown>[] = [];
  const write = (line: string) => void written.push(JSON.parse(line) as Record<string, unknown>);
  const lastId = () => (written[written.length - 1] as { request_id: string }).request_id;
  const answer = (id: string, over: Record<string, unknown> = {}): CliEvent => parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id, response: { session_url: URL_OK, bridge_epoch: 1, ...over } } }));
  const bridge = (state: string, epoch?: number): CliEvent => parseCliLine(JSON.stringify({ type: "system", subtype: "bridge_state", state, ...(epoch === undefined ? {} : { bridge_epoch: epoch }) }));
  return { clock, remote, written, write, lastId, answer, bridge };
}

describe("ChatRemote: switching on with a process", () => {
  it("writes the request, shows connecting, then connected with the link", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    expect(s.remote.view("t1")).toMatchObject({ state: "off", canSwitch: true, mayBeLive: false });
    expect(s.remote.set("t1", true)).toMatchObject({ state: "connecting" });
    expect(s.written).toEqual([expect.objectContaining({ type: "control_request", request: { subtype: "remote_control", enabled: true } })]);
    expect(s.remote.handle("t1", s.answer(s.lastId()))).toBe(true);
    expect(s.remote.view("t1")).toMatchObject({ state: "connecting" });
    expect(s.remote.handle("t1", s.bridge("ready"))).toBe(true);
    expect(s.remote.view("t1").state).toBe("connecting");
    s.remote.handle("t1", s.bridge("connected", 1));
    expect(s.remote.view("t1")).toMatchObject({ state: "connected", canSwitch: true, mayBeLive: false });
  });

  it("an answer without an address keeps connecting until the bridge says connected; a bad address is never shown", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.handle("t1", s.answer(s.lastId(), { session_url: "https://claude.ai.evil.example/x" }));
    expect(s.remote.view("t1")).toMatchObject({ state: "connecting" });
    s.remote.handle("t1", s.bridge("connected"));
    expect(s.remote.view("t1")).toMatchObject({ state: "connected" });
  });

  it("a refusal shows failed with the reason the CLI gave, and a new switch-on writes a new request (R-5)", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.handle("t1", parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: s.lastId(), error: "Remote Control needs a Claude subscription." } })));
    expect(s.remote.view("t1")).toMatchObject({ state: "failed", detail: "Remote Control needs a Claude subscription." });
    expect(s.remote.set("t1", true).state).toBe("connecting");
    expect(s.written).toHaveLength(2);
  });

  it("a switch-on while connecting or connected writes nothing", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.set("t1", true);
    s.remote.handle("t1", s.bridge("connected"));
    s.remote.set("t1", true);
    expect(s.written).toHaveLength(1);
  });

  it("an effective wish from the setting writes the request after the spawn, a chosen 'off' beats the setting", () => { // @covers FR-01.86
    const on = setup(true);
    on.remote.attach("t1", on.write);
    expect(on.written).toHaveLength(1);
    expect(on.remote.view("t1").state).toBe("connecting");
    const off = setup(true);
    off.remote.set("t1", false);
    off.remote.attach("t1", off.write);
    expect(off.written).toHaveLength(0);
    expect(off.remote.view("t1").state).toBe("off");
    const fresh = setup(false);
    fresh.remote.noteSetting(true); // the boot read of the settings
    fresh.remote.attach("t1", fresh.write);
    expect(fresh.written).toHaveLength(1);
  });
});

describe("ChatRemote: switching off and late lines (R-4)", () => {
  it("off writes enabled:false, shows off and no link at once", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.handle("t1", s.answer(s.lastId()));
    s.remote.handle("t1", s.bridge("connected", 1));
    expect(s.remote.set("t1", false)).toMatchObject({ state: "off", canSwitch: true, mayBeLive: false });
    expect(s.written[1]).toMatchObject({ request: { subtype: "remote_control", enabled: false } });
  });

  it("on, off, then a late 'connected' line cannot bring it back", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.set("t1", false);
    s.remote.handle("t1", s.bridge("connected", 1));
    expect(s.remote.view("t1")).toMatchObject({ state: "off" });
  });

  it("on, off, on: the answer and the lines of the first attempt are ignored, the second counts", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    const first = s.lastId();
    s.remote.set("t1", false);
    s.remote.set("t1", true);
    const second = s.lastId();
    expect(second).not.toBe(first);
    s.remote.handle("t1", s.answer(first, { session_url: "https://claude.ai/code/session_FIRST", bridge_epoch: 1 }));
    expect(s.remote.view("t1")).toMatchObject({ state: "connecting" });
    s.remote.handle("t1", s.answer(second, { bridge_epoch: 2 }));
    s.remote.handle("t1", s.bridge("connected", 1)); // a line of the first connection
    expect(s.remote.view("t1").state).toBe("connecting");
    s.remote.handle("t1", s.bridge("connected", 2));
    expect(s.remote.view("t1")).toMatchObject({ state: "connected" });
  });

  it("any other bridge value while connected goes back to connecting and restarts the wait", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.handle("t1", s.answer(s.lastId(), { bridge_epoch: null })); // a `connected` line counts only after its request was answered (X-1)
    s.remote.handle("t1", s.bridge("connected"));
    s.clock.t += 20_000;
    s.remote.handle("t1", s.bridge("reconnecting"));
    expect(s.remote.view("t1").state).toBe("connecting");
    s.clock.t += 20_000;
    expect(s.remote.view("t1").state).toBe("connecting"); // 20 s into the new wait
    s.clock.t += 11_000;
    expect(s.remote.view("t1")).toMatchObject({ state: "failed", detail: "Claude Code did not answer." });
  });

  it("a rejected switch-off sets failed with the CLI's text", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.set("t1", false);
    s.remote.handle("t1", parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: s.lastId(), error: "Cannot disconnect now." } })));
    expect(s.remote.view("t1")).toMatchObject({ state: "failed", detail: "Cannot disconnect now.", mayBeLive: true });
    s.remote.set("t1", false); // Switch off again writes a new request
    expect(s.written[s.written.length - 1]).toMatchObject({ request: { subtype: "remote_control", enabled: false } });
  });

  it("the setting changed after the spawn does not touch the running chat: a later 'connected' is still applied (C-2)", () => { // @covers FR-01.86
    const s = setup(true);
    s.remote.attach("t1", s.write); // wish null, setting on: the process is switched on
    s.remote.handle("t1", s.answer(s.lastId()));
    s.remote.noteSetting(false);
    s.remote.handle("t1", s.bridge("connected", 1));
    expect(s.remote.view("t1").state).toBe("connected");
  });

  it("bridge lines are ignored without a wish or without a process; other control responses are not consumed", () => { // @covers FR-01.86
    const s = setup();
    expect(s.remote.handle("t1", s.bridge("connected"))).toBe(true); // consumed, nothing changes
    expect(s.remote.view("t1").state).toBe("off");
    expect(s.remote.handle("t1", parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: "int-1" } })))).toBe(false);
    expect(s.remote.handle("t1", parseCliLine(JSON.stringify({ type: "system", subtype: "init" })))).toBe(false);
  });
});

describe("ChatRemote: waiting, exit, timeout and drops", () => {
  it("without a process a switch-on stores the wish: 'waiting', no link; the next spawn connects", () => { // @covers FR-01.86
    const s = setup();
    expect(s.remote.set("t1", true)).toMatchObject({ state: "waiting", canSwitch: true, mayBeLive: false });
    expect(s.written).toHaveLength(0);
    s.remote.attach("t1", s.write);
    expect(s.remote.view("t1").state).toBe("connecting");
    expect(s.written).toHaveLength(1);
  });

  it("the process ends while wanted: waiting and no link; when not wanted: off", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.handle("t1", s.answer(s.lastId()));
    s.remote.handle("t1", s.bridge("connected", 1));
    s.remote.onExit("t1");
    expect(s.remote.view("t1")).toMatchObject({ state: "waiting", canSwitch: true, mayBeLive: false });
    s.remote.set("t1", false);
    expect(s.remote.view("t1").state).toBe("off");
  });

  it("with the setting on and no choice, the view says waiting; the setting off says off", () => { // @covers FR-01.86
    const s = setup(true);
    expect(s.remote.view("t9").state).toBe("waiting");
    s.remote.noteSetting(false);
    expect(s.remote.view("t9").state).toBe("off");
  });

  it("connecting times out after 30 s, on a read and on the sweep, with the injected clock", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.clock.t += REMOTE_WAIT_MS - 1;
    expect(s.remote.view("t1").state).toBe("connecting");
    s.clock.t += 1;
    s.remote.sweep();
    expect(s.remote.view("t1")).toMatchObject({ state: "failed", detail: "Claude Code did not answer." });
    expect(s.remote.view("t1").mayBeLive).toBe(true);
    s.remote.handle("t1", s.answer("rc-superseded")); // an answer of another request changes nothing
    expect(s.remote.view("t1").state).toBe("failed");
  });

  it("after the timeout a late answer and a late 'connected' of the CURRENT request bring it to connected (C-1)", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.clock.t += REMOTE_WAIT_MS;
    expect(s.remote.view("t1")).toMatchObject({ state: "failed", mayBeLive: true });
    s.remote.handle("t1", s.answer(s.lastId()));
    s.remote.handle("t1", s.bridge("connected", 1));
    expect(s.remote.view("t1")).toMatchObject({ state: "connected", canSwitch: true, mayBeLive: false });
  });

  it("on, off, on: a stale 'connected' of the first attempt before the second answer does not connect (X-1)", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.set("t1", false);
    s.remote.set("t1", true);
    s.remote.handle("t1", s.bridge("connected", 1)); // the first attempt's line
    expect(s.remote.view("t1").state).toBe("connecting");
    s.remote.handle("t1", s.answer(s.lastId(), { bridge_epoch: 2 }));
    expect(s.remote.view("t1")).toMatchObject({ state: "connecting" });
    s.remote.handle("t1", s.bridge("connected", 2));
    expect(s.remote.view("t1").state).toBe("connected");
  });

  it("a 'connected' line before its answer is applied when the epochs match or the answer has none (X-1)", () => { // @covers FR-01.86
    for (const [lineEpoch, answerEpoch] of [[1, 1], [1, null]] as const) {
      const s = setup();
      s.remote.attach("t1", s.write);
      s.remote.set("t1", true);
      s.remote.handle("t1", s.bridge("connected", lineEpoch));
      expect(s.remote.view("t1").state).toBe("connecting");
      s.remote.handle("t1", s.answer(s.lastId(), { bridge_epoch: answerEpoch }));
      expect(s.remote.view("t1")).toMatchObject({ state: "connected" });
    }
  });

  it("an unanswered switch-off fails after the wait with mayBeLive; a late success answer sets off (D-2)", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.set("t1", false);
    expect(s.remote.view("t1")).toMatchObject({ state: "off", mayBeLive: false }); // pending: the row may show off
    s.clock.t += REMOTE_WAIT_MS;
    expect(s.remote.view("t1")).toMatchObject({ state: "failed", mayBeLive: true, pending: false, detail: "Claude Code did not confirm switching off." });
    const first = s.lastId();
    const n = s.written.length;
    s.remote.set("t1", false); // the switch is free again: one new switch-off
    expect(s.written).toHaveLength(n + 1);
    s.remote.handle("t1", s.answer(first, { session_url: undefined })); // a late answer of the FIRST request is superseded
    expect(s.remote.view("t1")).toMatchObject({ state: "off", pending: true });
    s.remote.handle("t1", s.answer(s.lastId(), { session_url: undefined }));
    expect(s.remote.view("t1")).toMatchObject({ state: "off", mayBeLive: false, pending: false });
  });

  it("a late ok answer of the timed-out switch-off itself settles to off", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.set("t1", false);
    s.clock.t += REMOTE_WAIT_MS;
    expect(s.remote.view("t1")).toMatchObject({ state: "failed", pending: false });
    s.remote.handle("t1", s.answer(s.lastId(), { session_url: undefined }));
    expect(s.remote.view("t1")).toMatchObject({ state: "off", mayBeLive: false, pending: false });
  });

  it("a write failure while switching off gives failed with mayBeLive (D-2)", () => { // @covers FR-01.86
    const s = setup();
    let broken = false;
    s.remote.attach("t1", (l) => { if (broken) throw new Error("EPIPE"); s.write(l); });
    s.remote.set("t1", true);
    broken = true;
    expect(s.remote.set("t1", false)).toMatchObject({ state: "failed", mayBeLive: true, detail: "Claude Code could not be reached." });
  });

  it("a refusal text that quotes an address shows [address] (D-3)", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.handle("t1", parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: s.lastId(), error: "Cannot reach https://claude.ai/code/session_FIXTURE now" } })));
    const v = s.remote.view("t1");
    expect(v.detail).toBe("Cannot reach [address] now");
    expect(JSON.stringify(v)).not.toContain("claude.ai");
  });

  it("an explicit switch-off survives the task being taken away: with the setting on, the next spawn writes no request (D-4)", () => { // @covers FR-01.86
    const s = setup(true);
    s.remote.attach("t1", s.write);
    s.remote.set("t1", false);
    s.remote.endTask("t1", "task_taken");
    s.remote.onExit("t1");
    const before = s.written.length;
    s.remote.attach("t1", s.write);
    expect(s.written).toHaveLength(before);
    expect(s.remote.view("t1").state).toBe("off");
  });

  it("a late line after a timeout is ignored when the request was superseded or the wish is off (C-1)", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    const first = s.lastId();
    s.clock.t += REMOTE_WAIT_MS;
    s.remote.set("t1", false); // a new request supersedes the first
    s.remote.handle("t1", s.answer(first));
    s.remote.handle("t1", s.bridge("connected", 1));
    expect(s.remote.view("t1")).toMatchObject({ state: "off", mayBeLive: false });
  });

  it("a write that fails shows failed without an exception", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", () => { throw new Error("EPIPE C:\\secret\\path"); });
    expect(s.remote.set("t1", true)).toMatchObject({ state: "failed", detail: "Claude Code could not be reached." });
  });

  it("the chat ending because the task was taken away drops wish and state; a made_room end keeps the wish", () => { // @covers FR-01.86
    for (const reason of ["task_closed", "view_switched", "task_taken"] as const) {
      const s = setup();
      s.remote.attach("t1", s.write);
      s.remote.set("t1", true);
      s.remote.endTask("t1", reason);
      s.remote.onExit("t1");
      expect(s.remote.view("t1"), reason).toMatchObject({ state: "off", canSwitch: true, mayBeLive: false });
    }
    const keep = setup();
    keep.remote.attach("t1", keep.write);
    keep.remote.set("t1", true);
    keep.remote.endTask("t1", "made_room");
    keep.remote.onExit("t1");
    expect(keep.remote.view("t1").state).toBe("waiting");
  });

  it("dropAll (the chat setting went off) clears every task; a view creates no record", () => { // @covers FR-01.86
    const s = setup();
    s.remote.set("t1", true);
    s.remote.set("t2", true);
    s.remote.dropAll();
    expect(s.remote.view("t1").state).toBe("off");
    expect(s.remote.view("t2").state).toBe("off");
    s.remote.view("t3");
    s.remote.attach("t3", s.write);
    s.remote.onExit("t3"); // no wish: the record leaves with the process
    expect(s.remote.view("t3").state).toBe("off");
  });

  it("the address is never handed out: the view has no field for it and nothing it holds contains it", () => { // @covers FR-01.86
    const s = setup();
    s.remote.attach("t1", s.write);
    s.remote.set("t1", true);
    s.remote.handle("t1", s.answer(s.lastId()));
    s.remote.handle("t1", s.bridge("connected", 1));
    const view = s.remote.view("t1");
    expect(view).not.toHaveProperty("url");
    expect(JSON.stringify(view)).not.toContain("session_");
    expect(JSON.stringify(view)).not.toContain("claude.ai");
  });
});
