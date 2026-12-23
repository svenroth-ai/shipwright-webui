/*
 * chat-session.requests.test.ts — pending permission, question and plan items
 * and what answering them writes to the CLI (FR-01.86, AC-4, AC-5, AC-7, E-4,
 * E-10, E-17). The recorded streams come from the live contract test; the line
 * we write for an answer is compared with the echo the real CLI printed.
 */
import { describe, expect, it } from "vitest";

import { ChatSession } from "./chat-session.js";
import { fixtureEvents, fixtureLines } from "./chat-test-fixtures.js";
import { ChatRefusal, type ChatItem } from "./chat-types.js";

/** Feed a recording up to and including its first request for `tool`. */
function untilRequest(name: string, tool: string): { session: ChatSession; id: string; rest: ReturnType<typeof fixtureEvents> } {
  const session = new ChatSession("t1");
  const events = fixtureEvents(name);
  const at = events.findIndex((e) => e.kind === "permission_request" && e.toolName === tool);
  if (at < 0) throw new Error(`${name}: no ${tool} request`);
  for (const ev of events.slice(0, at + 1)) session.feed(ev);
  const req = events[at];
  return { session, id: req?.kind === "permission_request" ? `req:${req.requestId}` : "", rest: events.slice(at + 1) };
}

const echoOf = (name: string, id: string) => fixtureLines(name).map((l) => JSON.parse(l) as { type: string; response?: { request_id?: string } }).find((o) => o.type === "control_response" && o.response?.request_id === id.replace(/^req:/, ""));
const codeOf = (fn: () => unknown): string | undefined => { try { fn(); } catch (e) { return e instanceof ChatRefusal ? e.code : String(e); } return undefined; };

describe("permission (AC-4)", () => {
  it("shows a can_use_tool request as a pending permission item with the original input", () => { // @covers FR-01.86
    const { session, id } = untilRequest("permission-allow", "Write");
    expect(session.getItem(id)).toMatchObject({ kind: "permission", toolName: "Write", state: "pending" });
    expect(session.hasPending()).toBe(true);
    expect(session.meta().status).toBe("running");
  });

  it("allow writes an allow control_response with the original input; the item is decided", () => { // @covers FR-01.86
    const { session, id, rest } = untilRequest("permission-allow", "Write");
    const line = session.decidePermission(id, "allow");
    expect(JSON.parse(line)).toEqual(echoOf("permission-allow", id));
    expect(session.getItem(id)).toMatchObject({ state: "allowed" });
    for (const ev of rest) session.feed(ev);
    expect(session.meta().status).toBe("idle");
  });

  it("deny writes a deny control_response with a message", () => { // @covers FR-01.86
    const { session, id } = untilRequest("permission-deny", "Write");
    const line = session.decidePermission(id, "deny");
    expect(JSON.parse(line)).toEqual(echoOf("permission-deny", id));
    expect(session.getItem(id)).toMatchObject({ state: "denied", message: "The user denied this tool call." });
  });

  it("allow with remember passes the CLI's own suggestion as updatedPermissions", () => { // @covers FR-01.86
    const { session, id } = untilRequest("permission-allow", "Write");
    const body = JSON.parse(session.decidePermission(id, "allow", undefined, true)).response.response;
    expect(body.updatedPermissions).toEqual([{ type: "setMode", mode: "acceptEdits", destination: "session" }]);
  });

  it("an unanswered request never times out inside the session", () => { // @covers FR-01.86
    const times = [0];
    const session = new ChatSession("t1", () => times[0] as number);
    const events = fixtureEvents("permission-allow");
    for (const ev of events.slice(0, events.findIndex((e) => e.kind === "permission_request") + 1)) session.feed(ev);
    times[0] = 7 * 24 * 3600 * 1000;
    expect(session.items.find((i) => i.kind === "permission")).toMatchObject({ state: "pending" });
  });

  it("first answer wins: a second answer is already_decided, an unknown id or another kind is unknown_item (E-10)", () => { // @covers FR-01.86
    const { session, id } = untilRequest("permission-allow", "Write");
    session.decidePermission(id, "allow");
    expect(codeOf(() => session.decidePermission(id, "deny"))).toBe("already_decided");
    expect(codeOf(() => session.decidePermission("nope", "allow"))).toBe("unknown_item");
    expect(codeOf(() => session.answerQuestion(id, { q: "a" }))).toBe("unknown_item");
    expect(codeOf(() => session.decidePlan(id, true))).toBe("unknown_item");
  });
});

describe("question and plan (AC-5)", () => {
  it("shows AskUserQuestion as a pending question item with its options", () => { // @covers FR-01.86
    const { session, id } = untilRequest("ask-user-question", "AskUserQuestion");
    const item = session.getItem(id);
    expect(item).toMatchObject({ kind: "question", state: "pending" });
    expect(item?.kind === "question" && item.questions[0]?.options.length).toBeGreaterThanOrEqual(3);
  });

  it("answers with updatedInput carrying questions and answers keyed by the question text", () => { // @covers FR-01.86
    const { session, id } = untilRequest("ask-user-question", "AskUserQuestion");
    const echo = echoOf("ask-user-question", id) as { response: { response: { updatedInput: { answers: Record<string, string> } } } };
    const answers = echo.response.response.updatedInput.answers;
    const line = session.answerQuestion(id, answers);
    expect(JSON.parse(line)).toEqual(echo);
    expect(session.getItem(id)).toMatchObject({ state: "answered", answers });
  });

  it("an answer that names none of the questions is refused (invalid_frame)", () => { // @covers FR-01.86
    const { session, id } = untilRequest("ask-user-question", "AskUserQuestion");
    expect(codeOf(() => session.answerQuestion(id, { "not a question": "x" }))).toBe("invalid_frame");
    expect(session.getItem(id)).toMatchObject({ state: "pending" });
  });

  it("shows ExitPlanMode as a pending plan; approve is an allow with the original input, keep planning a deny", () => { // @covers FR-01.86
    const { session, id } = untilRequest("plan-approval", "ExitPlanMode");
    const item = session.getItem(id);
    expect(item).toMatchObject({ kind: "plan", state: "pending" });
    expect(item?.kind === "plan" && item.plan.length).toBeGreaterThan(0);
    expect(JSON.parse(session.decidePlan(id, true))).toEqual(echoOf("plan-approval", id));
    const again = untilRequest("plan-approval", "ExitPlanMode");
    const deny = JSON.parse(again.session.decidePlan(again.id, false)).response.response;
    expect(deny).toMatchObject({ behavior: "deny" });
    expect(again.session.getItem(again.id)).toMatchObject({ state: "rejected" });
  });
});

describe("stop, mode and model (AC-7, E-4, E-17)", () => {
  it("stop writes an interrupt, withdraws what waits for the human and keeps the session usable", () => { // @covers FR-01.86
    const { session, id } = untilRequest("permission-allow", "Write");
    const body = JSON.parse(session.interrupt());
    expect(body).toMatchObject({ type: "control_request", request: { subtype: "interrupt" } });
    expect(session.getItem(id)).toMatchObject({ state: "withdrawn" });
    expect(() => session.addUserMessage("next")).not.toThrow();
  });

  it("set_mode accepts exactly default, acceptEdits, auto, plan and refuses everything else with invalid_mode", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    for (const m of ["default", "acceptEdits", "auto", "plan"]) expect(JSON.parse(session.setMode(m)).request).toEqual({ subtype: "set_permission_mode", mode: m });
    for (const m of ["bypassPermissions", "dontAsk", "", "PLAN", "plan "]) expect(codeOf(() => session.setMode(m)), m).toBe("invalid_mode");
  });

  it("the meta reflects the value the CLI confirms, not the value requested", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    const id = (JSON.parse(session.setMode("plan")) as { request_id: string }).request_id;
    expect(session.meta().mode).toBeNull();
    session.feed({ kind: "control_response", requestId: id, ok: true, response: { mode: "plan" }, error: null });
    expect(session.meta().mode).toBe("plan");
    const mid = (JSON.parse(session.setModel("sonnet")) as { request_id: string }).request_id;
    session.feed({ kind: "control_response", requestId: mid, ok: true, response: { model: "claude-sonnet-5-5" }, error: null });
    expect(session.meta().model).toBe("claude-sonnet-5-5");
    const bad = (JSON.parse(session.setModel("opus")) as { request_id: string }).request_id;
    session.feed({ kind: "control_response", requestId: bad, ok: false, response: null, error: "no" });
    expect(session.meta().model).toBe("claude-sonnet-5-5");
    expect(session.items.some((i: ChatItem) => i.kind === "notice" && i.level === "warn")).toBe(true);
  });

  it("set_model refuses an empty or odd model string (invalid_model)", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    for (const m of ["", "a b", "x;y", "z".repeat(101)]) expect(codeOf(() => session.setModel(m)), m).toBe("invalid_model");
  });

  it("an init that reports bypassPermissions, or lacks the expected shape, is a fatal signal", () => { // @covers FR-01.86
    const session = new ChatSession("t1");
    expect(session.feed({ kind: "init", model: "m", permissionMode: "bypassPermissions", sessionId: "s", capabilities: null })).toMatchObject({ fatal: "bypass_detected" });
    expect(session.feed({ kind: "init", model: null, permissionMode: null, sessionId: null, capabilities: null })).toMatchObject({ fatal: "chat_cli_incompatible" });
    expect(session.meta().status).toBe("idle");
  });
});
