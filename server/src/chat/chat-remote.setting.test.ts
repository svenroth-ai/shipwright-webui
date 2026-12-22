/*
 * chat-remote.setting.test.ts — saving the setting "Remote Control for every chat" drives every chat (FR-01.86, R-1 to R-5).
 * Lines have the shapes measured on CLI 2.1.353 (session address replaced by the fixture one).
 */
import { describe, expect, it } from "vitest";

import { parseCliLine, type CliEvent } from "./chat-protocol.js";
import { ChatRemote, REMOTE_WAIT_MS } from "./chat-remote.js";
import { redactAddresses } from "./chat-redact.js";

const URL_OK = "https://claude.ai/code/session_FIXTURE";

function setup(setting = false) {
  const clock = { t: 1_000 };
  const remote = new ChatRemote(() => clock.t);
  remote.noteSetting(setting);
  const written: { taskId: string; enabled: boolean; id: string }[] = [];
  const attach = (taskId: string) => remote.attach(taskId, (line) => {
    const m = JSON.parse(line) as { request_id: string; request: { enabled: boolean } };
    written.push({ taskId, enabled: m.request.enabled, id: m.request_id });
  });
  const lastOf = (taskId: string) => [...written].reverse().find((w) => w.taskId === taskId);
  const answer = (id: string): CliEvent => parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id, response: { session_url: URL_OK, bridge_epoch: 1 } } }));
  const answerOff = (id: string): CliEvent => parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id } }));
  const bridge = (state: string): CliEvent => parseCliLine(JSON.stringify({ type: "system", subtype: "bridge_state", state, bridge_epoch: 1 }));
  const connect = (taskId: string) => { remote.handle(taskId, answer(lastOf(taskId)!.id)); remote.handle(taskId, bridge("connected")); };
  return { clock, remote, written, attach, lastOf, answer, answerOff, bridge, connect };
}

describe("settingSaved: every chat follows", () => {
  it("on: a connected chat stays, off and connecting and failed chats are switched on, waiting chats stay waiting", () => { // @covers FR-01.86
    const s = setup();
    for (const t of ["off", "connecting", "connected", "failed"]) s.attach(t);
    s.remote.set("connecting", true);
    s.remote.set("connected", true); s.connect("connected");
    s.remote.set("failed", true);
    s.remote.handle("failed", parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: s.lastOf("failed")!.id, error: "no" } })));
    s.remote.set("waiting", true); // no process
    const before = s.written.length;
    s.remote.settingSaved(true);
    expect(s.written.slice(before).map((w) => w.taskId).sort()).toEqual(["failed", "off"]);
    expect(s.remote.view("connected")).toMatchObject({ state: "connected", on: true, own: false });
    expect(s.remote.view("connecting")).toMatchObject({ state: "connecting", on: true, pending: true });
    expect(s.remote.view("waiting")).toMatchObject({ state: "waiting", on: true, own: false });
  });

  it("off: connected, connecting and failed chats are switched off, an off chat is left alone", () => { // @covers FR-01.86
    const s = setup(true);
    for (const t of ["a", "b", "c", "d"]) s.attach(t);
    s.connect("a"); // a: connected by the setting
    s.remote.set("c", true); s.remote.handle("c", parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: s.lastOf("c")!.id, error: "no" } })));
    s.remote.set("d", false); s.remote.handle("d", s.answerOff(s.lastOf("d")!.id));
    const before = s.written.length;
    s.remote.settingSaved(false);
    expect(s.written.slice(before).map((w) => `${w.taskId}:${w.enabled}`).sort()).toEqual(["a:false", "b:false", "c:false"]);
    expect(s.remote.view("a")).toMatchObject({ state: "off", on: false, pending: true });
  });

  it("clears every chat's own choice, and a chat without a process follows the setting at once", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("x");
    s.remote.set("x", true);
    s.remote.set("idle", true); // no process, own on
    expect(s.remote.view("idle")).toMatchObject({ state: "waiting", own: true });
    s.remote.settingSaved(false);
    expect(s.remote.view("idle")).toMatchObject({ state: "off", on: false, own: false });
    expect(s.remote.view("x")).toMatchObject({ own: false, on: false });
    s.remote.settingSaved(true);
    s.remote.set("x", false);
    expect(s.remote.view("x")).toMatchObject({ own: true });
    expect(s.remote.view("idle")).toMatchObject({ state: "waiting", on: true, own: false });
  });

  it("a chat's own switch beats the setting until the setting is saved again", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("t"); s.connect("t");
    s.remote.set("t", false);
    s.remote.handle("t", s.answerOff(s.lastOf("t")!.id));
    expect(s.remote.view("t")).toMatchObject({ state: "off", own: true, on: false });
    s.remote.settingSaved(false);
    s.remote.settingSaved(true);
    expect(s.lastOf("t")).toMatchObject({ enabled: true });
    expect(s.remote.view("t")).toMatchObject({ state: "connecting", own: false });
  });

  it("the same value saved again still clears own choices and sends where the state disagrees (the route skips an unchanged value, the store does not)", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("t"); s.connect("t");
    s.remote.set("t", false);
    s.remote.handle("t", s.answerOff(s.lastOf("t")!.id));
    const n = s.written.length;
    s.remote.settingSaved(true);
    expect(s.written).toHaveLength(n + 1);
    expect(s.lastOf("t")).toMatchObject({ enabled: true });
    expect(s.remote.view("t")).toMatchObject({ state: "connecting", own: false });
  });

  it("a read that already put the new value in does not make the save a no-op: a connected chat is switched off and its own choice cleared", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("t"); s.connect("t");
    s.remote.noteSetting(false); // a read saw the new file bytes first
    s.remote.settingSaved(false);
    expect(s.lastOf("t")).toMatchObject({ enabled: false });
    expect(s.remote.view("t")).toMatchObject({ state: "off", own: false, pending: true });
  });

  it("a failed chat whose switch-off may not have gone through is switched off again, and shows on while it may be live", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("t"); s.connect("t");
    s.remote.set("t", false);
    s.clock.t += REMOTE_WAIT_MS;
    expect(s.remote.view("t")).toMatchObject({ state: "failed", mayBeLive: true, on: true });
    s.remote.settingSaved(false);
    expect(s.lastOf("t")).toMatchObject({ enabled: false });
    expect(s.remote.view("t")).toMatchObject({ state: "off", pending: true, on: false });
  });
});

describe("settingSaved: requests in flight (R-3)", () => {
  it("the answer and the timeout of an older request never settle the newer intent", () => { // @covers FR-01.86
    const s = setup(false);
    s.attach("t");
    s.remote.set("t", true);
    const first = s.lastOf("t")!;
    s.remote.settingSaved(true);
    expect(s.written.filter((w) => w.taskId === "t")).toHaveLength(1); // already connecting: the open request stays the current one
    s.remote.settingSaved(false);
    const off = s.lastOf("t")!;
    expect(off).toMatchObject({ enabled: false });
    s.remote.handle("t", s.answer(first.id)); // the older on-answer
    expect(s.remote.view("t")).toMatchObject({ state: "off", pending: true });
    s.clock.t += REMOTE_WAIT_MS - 1;
    expect(s.remote.view("t").state).toBe("off");
    s.remote.handle("t", s.answerOff(off.id));
    expect(s.remote.view("t")).toMatchObject({ state: "off", pending: false, on: false });
  });

  it("a session switch and a save, in both orders: the later action wins", () => { // @covers FR-01.86
    const a = setup(false);
    a.attach("t");
    a.remote.set("t", true); a.connect("t");
    a.remote.settingSaved(false); // the save wins over the own on: the chat is switched off
    expect(a.remote.view("t")).toMatchObject({ state: "off", own: false });
    const b = setup(false);
    b.attach("t");
    b.remote.settingSaved(true);
    b.remote.set("t", false);
    expect(b.remote.view("t")).toMatchObject({ own: true, on: false });
    b.remote.settingSaved(false);
    expect(b.remote.view("t")).toMatchObject({ own: false, on: false });
  });

  it("a process that starts after the save follows the saved value, one that starts before is driven by it", () => { // @covers FR-01.86
    const s = setup(false);
    s.attach("early");
    s.remote.settingSaved(true);
    s.attach("late");
    expect(s.lastOf("early")).toMatchObject({ enabled: true });
    expect(s.lastOf("late")).toMatchObject({ enabled: true });
  });

  it("the boot read never puts an older value back after a save (R-1)", () => { // @covers FR-01.86
    const s = setup(false);
    s.remote.settingSaved(true);
    s.remote.noteSetting(false); // a read that started before the save lands late
    s.attach("t");
    expect(s.lastOf("t")).toMatchObject({ enabled: true });
    expect(s.remote.view("none")).toMatchObject({ state: "waiting", on: true });
  });
});

describe("round 1: pending, same value after a failure, stale deadline, a swept record", () => {
  const refuse = (s: ReturnType<typeof setup>, t: string) => s.remote.handle(t, parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: s.lastOf(t)!.id, error: "no" } })));

  it("pending is true only for a request without an answer: a bridge that drops back to connecting is not pending", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("t");
    expect(s.remote.view("t")).toMatchObject({ state: "connecting", pending: true });
    s.connect("t");
    expect(s.remote.view("t")).toMatchObject({ state: "connected", pending: false });
    s.remote.handle("t", s.bridge("reconnecting"));
    expect(s.remote.view("t")).toMatchObject({ state: "connecting", pending: false, on: true });
  });

  it("the same value saved after a refusal retries the failed chat with exactly one new request (R-3)", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("t");
    refuse(s, "t");
    expect(s.remote.view("t").state).toBe("failed");
    const n = s.written.length;
    s.remote.settingSaved(true);
    expect(s.written).toHaveLength(n + 1);
    expect(s.remote.view("t").state).toBe("connecting");
  });

  it("a connected line after off was answered, or after an on request was refused, shows the switch on and asks to switch it off; nothing is resent", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("t"); // on request unanswered
    s.remote.set("t", false);
    s.remote.handle("t", s.answerOff(s.lastOf("t")!.id));
    expect(s.remote.view("t").state).toBe("off");
    const n = s.written.length;
    s.remote.handle("t", s.bridge("connected"));
    expect(s.remote.view("t")).toMatchObject({ state: "failed", mayBeLive: true, on: true, pending: false });
    expect(s.written).toHaveLength(n);
    s.remote.set("t", false);
    expect(s.written).toHaveLength(n + 1);
    const r = setup(true);
    r.attach("u");
    refuse(r, "u");
    expect(r.remote.view("u").state).toBe("failed");
    r.remote.handle("u", r.bridge("connected"));
    expect(r.remote.view("u")).toMatchObject({ state: "failed", mayBeLive: true, on: true });
  });

  it("dropAll keeps an explicit switch-off: with the setting on, the next spawn sends no on request and the view says off with an own choice", () => { // @covers FR-01.86
    const s = setup(true);
    s.attach("t"); s.connect("t");
    s.remote.set("t", false);
    s.remote.handle("t", s.answerOff(s.lastOf("t")!.id));
    s.attach("u"); // a chat that follows the setting goes
    s.remote.dropAll();
    const n = s.written.length;
    s.attach("t");
    expect(s.written).toHaveLength(n);
    expect(s.remote.view("t")).toMatchObject({ state: "off", own: true, on: false });
    s.attach("u");
    expect(s.written).toHaveLength(n + 1);
  });

  it("the older deadline passing while the newer request is pending does not fail the newer one", () => { // @covers FR-01.86
    const s = setup(false);
    s.attach("t");
    s.remote.set("t", true); // request A at 1 000
    s.clock.t += 20_000;
    s.remote.settingSaved(true); // already connecting: A stays the current one
    s.remote.settingSaved(false); // request B (off) at 21 000
    const b = s.lastOf("t")!;
    expect(b).toMatchObject({ enabled: false });
    s.clock.t = 1_000 + REMOTE_WAIT_MS + 1; // A's deadline is behind us, B is 10 s old
    expect(s.remote.view("t")).toMatchObject({ state: "off", pending: true });
    s.remote.handle("t", s.answerOff(b.id));
    expect(s.remote.view("t")).toMatchObject({ state: "off", pending: false, mayBeLive: false });
  });

  it("a failed chat whose process ended falls back to the wish, and a save then sweeps the record: the row's jump is pinned", () => { // @covers FR-01.86
    const s = setup(false);
    s.attach("t");
    s.remote.set("t", true);
    refuse(s, "t");
    expect(s.remote.view("t")).toMatchObject({ state: "failed", own: true });
    s.remote.onExit("t");
    expect(s.remote.view("t")).toMatchObject({ state: "waiting", own: true, on: true });
    s.remote.settingSaved(true);
    expect(s.remote.view("t")).toMatchObject({ state: "waiting", own: false, on: true }); // no process, own choice cleared: the new setting decides
    s.remote.settingSaved(false);
    expect(s.remote.view("t")).toMatchObject({ state: "off", own: false, on: false });
  });
});

describe("redactAddresses (R-5)", () => {
  it("removes an address with and without a scheme, anywhere in a text", () => { // @covers FR-01.86
    const t = `Open ${URL_OK} or claude.ai/code/session_FIXTURE or www.claude.ai/code/x now; also http://x.test/y`;
    const out = redactAddresses(t);
    expect(out).not.toContain("session_FIXTURE");
    expect(out).not.toContain("claude.ai/");
    expect(out).not.toContain("x.test");
    expect(out).toContain("[address]");
    expect(redactAddresses("see claude.ai:443/code/session_FIXTURE now")).toBe("see [address] now");
    expect(redactAddresses("Remote Control needs a subscription.")).toBe("Remote Control needs a subscription.");
  });

  it("covers the Remote Control detail, a line that is not JSON and the stderr tail", () => { // @covers FR-01.86
    const s = setup();
    s.attach("t");
    s.remote.set("t", true);
    s.remote.handle("t", parseCliLine(JSON.stringify({ type: "control_response", response: { subtype: "error", request_id: s.lastOf("t")!.id, error: "see claude.ai/code/session_FIXTURE" } })));
    expect(JSON.stringify(s.remote.view("t"))).not.toContain("session_FIXTURE");
    const ev = parseCliLine("not json claude.ai/code/session_FIXTURE https://claude.ai/code/session_FIXTURE");
    expect(ev.kind).toBe("diagnostic");
    expect(JSON.stringify(ev)).not.toContain("session_FIXTURE");
  });
});
