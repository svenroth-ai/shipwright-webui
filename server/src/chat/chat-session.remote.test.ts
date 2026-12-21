/*
 * chat-session.remote.test.ts — messages that came from another device (FR-01.86, E-4, R-7, R-8).
 * The four lines of a phone message have the shape measured on CLI 2.1.353 (uuid of the user line = command_uuid, isReplay, origin human).
 */
import { describe, expect, it } from "vitest";

import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import type { ChatItem } from "./chat-types.js";

const feed = (s: ChatSession, ...lines: unknown[]) => { for (const l of lines) s.feed(parseCliLine(JSON.stringify(l))); };
const life = (uuid: string, state: string) => ({ type: "command_lifecycle", command_uuid: uuid, state });
const INIT = { type: "system", subtype: "init", model: "m", permissionMode: "default", session_id: "s1" };
const RESULT = { type: "result", subtype: "success", is_error: false, usage: {} };
const userLine = (uuid: string, text: string, replay = true) => ({ type: "user", message: { role: "user", content: [{ text, type: "text" }] }, parent_tool_use_id: null, uuid, isReplay: replay, origin: { kind: "human" } });
const users = (s: ChatSession) => s.items.filter((i): i is Extract<ChatItem, { kind: "user" }> => i.kind === "user");
const phone = (s: ChatSession, uuid = "u1", text = "From the phone") => feed(s, life(uuid, "queued"), life(uuid, "started"), INIT, userLine(uuid, text));

describe("a remote user message (E-4, R-7)", () => {
  it("becomes a user item marked remote, followed by the reply, without a reload", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    phone(s);
    expect(users(s)).toMatchObject([{ text: "From the phone", remote: true }]);
    feed(s, { type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "text", text: "Reply" }] } }, RESULT, life("u1", "completed"));
    expect(s.items.map((i) => i.kind)).toEqual(["user", "assistant_text"]);
    expect(s.meta().status).toBe("idle");
  });

  it("a user line whose uuid was not announced is an ordinary line and takes the ledger path", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    s.addUserMessage("local");
    feed(s, INIT, userLine("never-announced", "local"));
    expect(users(s).every((u) => u.remote !== true)).toBe(true);
    expect(s.hasUnconfirmedSend()).toBe(false); // confirmed as before
  });

  it("with a local message queued, the remote line neither confirms it nor is swallowed by it", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feed(s, INIT); // a turn is running
    const out = s.addUserMessage("queued local");
    expect(out).toContain("queued local");
    expect(users(s)[0]).toMatchObject({ queued: true });
    feed(s, life("u1", "queued"), userLine("u1", "From the phone"));
    expect(users(s)).toHaveLength(2);
    expect(users(s)[0]).toMatchObject({ text: "queued local", queued: true });
    expect(users(s)[1]).toMatchObject({ text: "From the phone", remote: true });
    expect(s.hasUnconfirmedSend()).toBe(true);
    feed(s, RESULT, life("u1", "completed"));
    expect(users(s)[0]).toMatchObject({ queued: true }); // still waiting for its own turn
    expect(s.hasUnconfirmedSend()).toBe(true);
  });

  it("a local message sent while the chat was idle is not confirmed by the end of the phone's turn", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    s.addUserMessage("sent while idle");
    expect(s.hasUnconfirmedSend()).toBe(true);
    phone(s);
    feed(s, RESULT, life("u1", "completed"));
    expect(s.hasUnconfirmedSend()).toBe(true); // the ledger's turn end was not called
    feed(s, INIT, userLine("local-own", "sent while idle"), RESULT); // its own turn confirms it as usual
    expect(s.hasUnconfirmedSend()).toBe(false);
  });

  it("an announced uuid decides alone: a phone message with the text of a queued local message is shown as remote and confirms nothing (D-1)", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    s.addUserMessage("yes");
    feed(s, life("u9", "queued"), INIT, userLine("u9", "yes"));
    expect(users(s).map((u) => [u.text, u.remote])).toEqual([["yes", undefined], ["yes", true]]);
    expect(s.hasUnconfirmedSend()).toBe(true); // the local message waits for its own replay
    feed(s, { type: "control_request", request_id: "r9", request: { subtype: "can_use_tool", tool_name: "Write", input: { file_path: "a.txt" }, tool_use_id: "toolu_r9" } });
    expect(s.getItem("req:r9")).toMatchObject({ kind: "permission", remote: true });
    feed(s, RESULT, life("u9", "completed"), INIT, userLine("local-own", "yes"), RESULT);
    expect(s.hasUnconfirmedSend()).toBe(false);
  });

  it("the announced set holds 64 ids, oldest dropped first; a completed id leaves it", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    for (let i = 0; i < 70; i++) feed(s, life(`u${i}`, "queued"));
    feed(s, userLine("u0", "dropped id")); // forgotten: ordinary line
    feed(s, userLine("u69", "kept id"));
    expect(users(s).find((u) => u.text === "dropped id")?.remote).toBeUndefined();
    expect(users(s).find((u) => u.text === "kept id")?.remote).toBe(true);
    feed(s, life("u68", "completed"), userLine("u68", "after completed"));
    expect(users(s).find((u) => u.text === "after completed")?.remote).toBeUndefined();
  });

  it("the announced set is gone after the session ended", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    feed(s, life("u1", "queued"));
    s.end("closed");
    s.revive();
    feed(s, userLine("u1", "late"));
    expect(users(s)[0]?.remote).toBeUndefined();
  });
});

describe("requests of a remote turn are marked (R-8)", () => {
  const ask = (id: string) => ({ type: "control_request", request_id: id, request: { subtype: "can_use_tool", tool_name: "Write", input: { file_path: "a.txt" }, tool_use_id: `toolu_${id}` } });

  it("a permission raised in a remote turn carries remote, one in a later local turn does not", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    phone(s);
    feed(s, ask("r1"));
    expect(s.getItem("req:r1")).toMatchObject({ kind: "permission", remote: true });
    feed(s, RESULT, life("u1", "completed"), INIT, ask("r2"));
    expect(s.getItem("req:r2")).toMatchObject({ kind: "permission" });
    expect((s.getItem("req:r2") as { remote?: true }).remote).toBeUndefined();
  });

  it("a question and a plan of a remote turn carry remote too", () => { // @covers FR-01.86
    const s = new ChatSession("t1");
    phone(s);
    feed(s, { type: "control_request", request_id: "q1", request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", input: { questions: [{ question: "Q?", options: [{ label: "A" }] }] } } },
      { type: "control_request", request_id: "p1", request: { subtype: "can_use_tool", tool_name: "ExitPlanMode", input: { plan: "1. go" } } });
    expect(s.getItem("req:q1")).toMatchObject({ kind: "question", remote: true });
    expect(s.getItem("req:p1")).toMatchObject({ kind: "plan", remote: true });
  });
});
