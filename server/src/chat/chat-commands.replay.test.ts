/*
 * chat-commands.replay.test.ts — the line sequences the CLI printed for local commands, replayed through the
 * parser and the session (FR-01.86, unit 3b, E-9, E-10, E-11). Hand-written lines modelled on the probe.
 */
import { describe, expect, it } from "vitest";

import { parseCliLine } from "./chat-protocol.js";
import { initLine, resultLine } from "./chat-fake-child.js";
import { ChatSession } from "./chat-session.js";
import { fixtureLines } from "./chat-test-fixtures.js";
import type { ChatItem } from "./chat-types.js";

const SID = "11111111-2222-4333-8444-555555555555";
const feed = (s: ChatSession, ...lines: unknown[]) => { for (const l of lines) s.feed(parseCliLine(typeof l === "string" ? l : JSON.stringify(l))); };
const replay = (content: string) => ({ type: "user", message: { role: "user", content }, parent_tool_use_id: null, isReplay: true });
const assistantLine = (text: string) => ({ type: "assistant", message: { id: "msg_local", role: "assistant", content: [{ type: "text", text }] } });
const userItems = (s: ChatSession) => s.items.filter((i): i is Extract<ChatItem, { kind: "user" }> => i.kind === "user");
const queuedIds = (s: ChatSession) => userItems(s).filter((i) => i.queued).map((i) => i.text);
const session = () => { const s = new ChatSession("t1"); s.boundSessionId = SID; return s; };

const COMPACT = [
  { type: "system", subtype: "status", status: "compacting" },
  { type: "system", subtype: "hook_started", hook_name: "PreCompact" },
  { type: "system", subtype: "status", status: null, compact_result: "success" },
  initLine(),
  { type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "manual", pre_tokens: 1234 } },
  { type: "user", message: { role: "user", content: "This session is being continued... SUMMARY TEXT THAT MUST NOT BECOME A BUBBLE" } },
  replay("<local-command-stdout>Compacted </local-command-stdout>"),
  resultLine(),
];

describe("the ignored lines (E-9)", () => {
  // @covers FR-01.86
  it("conversation_reset and background_tasks_changed are known: the unknown-line counter stays at zero", () => {
    const s = session();
    feed(s, { type: "conversation_reset" }, { type: "system", subtype: "background_tasks_changed", tasks: [] }, { type: "system", subtype: "session_title_changed", title: "x" });
    expect(s.meta().unknownLines).toBe(0);
  });

  // @covers FR-01.86
  it("compact_boundary produces exactly one quiet notice, and the summary never becomes an item", () => {
    const s = session();
    s.addUserMessage("/compact");
    feed(s, initLine(), ...COMPACT);
    const notices = s.items.filter((i) => i.kind === "notice");
    expect(notices).toEqual([expect.objectContaining({ text: "Conversation compacted", level: "info" })]);
    expect(JSON.stringify(s.items)).not.toContain("SUMMARY TEXT");
    expect(JSON.stringify(s.items)).not.toContain("local-command-stdout");
    expect(s.meta().unknownLines).toBe(0);
    expect(s.meta().status).toBe("idle");
  });
});

describe("a message is confirmed exactly once (E-10)", () => {
  // @covers FR-01.86
  it("a message queued behind /compact stays queued until its own turn", () => {
    const s = session();
    s.addUserMessage("/compact");
    feed(s, initLine()); // running
    s.addUserMessage("next question"); // queued
    expect(queuedIds(s)).toEqual(["next question"]);
    feed(s, ...COMPACT.slice(2)); // the summary line and the local echo do not confirm it; the result confirms /compact
    expect(queuedIds(s)).toEqual(["next question"]);
    feed(s, initLine(), replay("next question"), assistantLine("ok"), resultLine());
    expect(queuedIds(s)).toEqual([]);
  });

  // @covers FR-01.86
  it("a second message written during the first turn (probe, CLI 2.1.353) stays queued through the first result and is confirmed at its own replay; the first is confirmed once", () => {
    const s = session();
    s.addUserMessage("first");
    feed(s, initLine(), { type: "system", subtype: "status", status: "requesting" }, replay("first"));
    expect(queuedIds(s)).toEqual([]);
    s.addUserMessage("second"); // written to stdin while the first turn streams
    expect(queuedIds(s)).toEqual(["second"]);
    feed(s, { type: "assistant", message: { id: "m1", role: "assistant", content: [{ type: "thinking", thinking: "hm" }] } }, assistantLine("answer one"), { type: "rate_limit_event" }, resultLine());
    expect(queuedIds(s)).toEqual(["second"]); // the first result confirms nothing more: the first message was already confirmed by its replay
    feed(s, initLine(), { type: "system", subtype: "status", status: "requesting" });
    expect(queuedIds(s)).toEqual(["second"]);
    feed(s, replay("second"));
    expect(queuedIds(s)).toEqual([]);
    feed(s, assistantLine("answer two"), resultLine());
    expect(userItems(s).map((u) => [u.text, u.queued === true])).toEqual([["first", false], ["second", false]]);
    expect(s.meta()).toMatchObject({ status: "idle", unknownLines: 0 });
  });

  // @covers FR-01.86
  it("an interrupt while a message is queued (probe, CLI 2.1.353): the queued message keeps waiting through the interrupted result and is confirmed at its own replay; the interrupted line confirms nothing", () => {
    const s = session();
    s.addUserMessage("A");
    feed(s, initLine(), { type: "system", subtype: "status", status: "requesting" }, replay("A"));
    s.addUserMessage("B"); // written while A's turn streams
    const wire = JSON.parse(s.interrupt()) as { request_id: string; request: { subtype: string } };
    expect(wire.request.subtype).toBe("interrupt");
    const itemsBefore = s.items.length;
    feed(s,
      { type: "control_response", response: { subtype: "success", request_id: wire.request_id, response: { still_queued: [] } } },
      { type: "user", message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] }, parent_tool_use_id: null },
      resultLine({ subtype: "error_during_execution", is_error: true, queued_turn_count: 0 }));
    expect(queuedIds(s)).toEqual(["B"]); // queued_turn_count 0 is no signal: B is still to run
    expect(s.items.length).toBe(itemsBefore); // the interrupted line made no item
    feed(s, initLine(), { type: "system", subtype: "status", status: "requesting" });
    expect(queuedIds(s)).toEqual(["B"]);
    feed(s, replay("B"));
    expect(queuedIds(s)).toEqual([]);
    feed(s, assistantLine("answer for B"), resultLine());
    expect(userItems(s).map((u) => [u.text, u.queued === true])).toEqual([["A", false], ["B", false]]);
    expect(s.meta()).toMatchObject({ status: "idle", unknownLines: 0 });
  });

  // @covers FR-01.86
  it("a message that is never replayed loses its waiting flag when the replay of a later message matches", () => {
    const s = session();
    s.addUserMessage("A");
    feed(s, initLine(), replay("A"));
    s.addUserMessage("B"); // queued, the interrupt makes the CLI drop it
    expect(queuedIds(s)).toEqual(["B"]);
    feed(s, assistantLine("partial"), resultLine({ subtype: "error_during_execution", is_error: true }));
    expect(queuedIds(s)).toEqual(["B"]); // no replay and no start yet: still waiting
    s.addUserMessage("C"); // sent while idle
    expect(queuedIds(s)).toEqual(["B"]);
    feed(s, initLine(), replay("C"));
    expect(queuedIds(s)).toEqual([]); // the dropped B only loses its flag, C is confirmed
    feed(s, assistantLine("answer"), resultLine());
    expect(userItems(s).map((u) => u.text)).toEqual(["A", "B", "C"]);
    s.addUserMessage("D");
    feed(s, initLine(), replay("D"), resultLine());
    expect(queuedIds(s)).toEqual([]);
  });

  // @covers FR-01.86
  it("a result without a replay confirms nothing while the queued message has not started (a turn the CLI began on its own)", () => {
    const s = session();
    s.addUserMessage("A");
    feed(s, initLine(), replay("A"));
    s.addUserMessage("B");
    feed(s, resultLine());
    expect(queuedIds(s)).toEqual(["B"]);
    feed(s, initLine(), assistantLine("background task finished"), resultLine());
    expect(queuedIds(s)).toEqual(["B"]);
    feed(s, initLine(), replay("B"), resultLine());
    expect(queuedIds(s)).toEqual([]);
  });

  // @covers FR-01.86
  it("a queued local command is confirmed by a result that names it (local_command), not before", () => {
    const s = session();
    s.addUserMessage("A");
    feed(s, initLine(), replay("A"));
    s.addUserMessage("/context");
    feed(s, resultLine());
    expect(queuedIds(s)).toEqual(["/context"]);
    feed(s, initLine(), assistantLine("Context: 12k"), resultLine({ local_command: "context" }));
    expect(queuedIds(s)).toEqual([]);
  });

  // @covers FR-01.86
  it("a typed command is matched by its command form, also behind an older message that is dropped", () => {
    const s = session();
    s.addUserMessage("A");
    feed(s, initLine(), replay("A"));
    s.addUserMessage("lost one");
    s.addUserMessage("/my-skill topic");
    feed(s, resultLine(), initLine(), replay("<command-message>my-skill</command-message>\n<command-name>/my-skill</command-name>\n<command-args>topic</command-args>"));
    expect(queuedIds(s)).toEqual([]);
  });

  // @covers FR-01.86
  it("a second replay that matches nothing inside a turn that already confirmed a message changes nothing", () => {
    const s = session();
    s.addUserMessage("A");
    feed(s, initLine(), replay("A"));
    s.addUserMessage("B");
    feed(s, replay("something odd"));
    expect(queuedIds(s)).toEqual(["B"]);
  });

  // @covers FR-01.86
  it("the command form is matched ignoring case: /My-Skill typed, /my-skill echoed", () => {
    const s = session();
    s.addUserMessage("A");
    feed(s, initLine(), replay("A"));
    s.addUserMessage("/My-Skill topic");
    feed(s, resultLine(), initLine(), replay("<command-message>my-skill</command-message>\n<command-name>/my-skill</command-name>\n<command-args>topic</command-args>"));
    expect(queuedIds(s)).toEqual([]);
  });

  // @covers FR-01.86
  it("a replay that matches nothing confirms the oldest message (degrades, never sticks)", () => {
    const s = session();
    s.addUserMessage("first");
    feed(s, initLine(), replay("something rewritten"));
    s.addUserMessage("second");
    expect(queuedIds(s)).toEqual(["second"]);
    feed(s, resultLine(), initLine(), replay("also rewritten"), resultLine());
    expect(queuedIds(s)).toEqual([]);
  });

  // @covers FR-01.86
  it("a local command without a replayed line (/context) is confirmed by the end of its turn, not the message behind it", () => {
    const s = session();
    s.addUserMessage("/context");
    feed(s, initLine());
    s.addUserMessage("behind");
    feed(s, assistantLine("Context: 12k tokens"), resultLine());
    expect(queuedIds(s)).toEqual(["behind"]);
    feed(s, initLine(), replay("behind"), resultLine());
    expect(queuedIds(s)).toEqual([]);
  });

  // @covers FR-01.86
  it("a hand-written /rename x sequence (title change, one assistant line, result; no replay) is confirmed by the end of its turn and leaves nothing unknown", () => {
    const s = session();
    s.addUserMessage("/rename x");
    feed(s, { type: "system", subtype: "session_title_changed", title: "x" }, initLine());
    s.addUserMessage("behind");
    feed(s, assistantLine("Session renamed to: x"), resultLine());
    expect(userItems(s).map((u) => [u.text, u.queued === true])).toEqual([["/rename x", false], ["behind", true]]);
    expect(s.items.some((i) => i.kind === "assistant_text")).toBe(true);
    expect(s.meta()).toMatchObject({ status: "idle", unknownLines: 0 });
  });

  // @covers FR-01.86
  it("the replayed command form of a typed command confirms it; a line that is not a replay confirms nothing", () => {
    const s = session();
    s.addUserMessage("first");
    feed(s, initLine());
    s.addUserMessage("/my-skill arg"); // queued
    feed(s, { type: "user", message: { role: "user", content: "a summary or any other line" } });
    expect(queuedIds(s)).toEqual(["/my-skill arg"]);
    feed(s, replay("first"), resultLine());
    feed(s, initLine(), replay("<command-message>my-skill</command-message>\n<command-name>/my-skill</command-name>\n<command-args>arg</command-args>"));
    expect(queuedIds(s)).toEqual([]);
    expect(userItems(s).map((i) => i.text)).toEqual(["first", "/my-skill arg"]); // the replay never adds an item
  });

  // @covers FR-01.86
  it("every confirming replay confirms the oldest message, so two queued ones clear in order", () => {
    const s = session();
    s.addUserMessage("a");
    feed(s, initLine());
    s.addUserMessage("b");
    s.addUserMessage("c");
    feed(s, replay("a"), resultLine(), initLine(), replay("b"));
    expect(queuedIds(s)).toEqual(["c"]);
    feed(s, resultLine(), initLine(), replay("c"), resultLine());
    expect(queuedIds(s)).toEqual([]);
  });
});

describe("the output of a local command is visible (E-11)", () => {
  // @covers FR-01.86
  it("one complete assistant line without stream events becomes assistant text", () => {
    const s = session();
    s.addUserMessage("/context");
    feed(s, initLine(), assistantLine("Context usage: 12,000 of 200,000 tokens"), resultLine());
    const texts = s.items.filter((i): i is Extract<ChatItem, { kind: "assistant_text" }> => i.kind === "assistant_text");
    expect(texts.map((t) => t.text)).toEqual(["Context usage: 12,000 of 200,000 tokens"]);
    expect(texts[0]?.done).toBe(true);
    expect(s.meta().status).toBe("idle");
  });
});

describe("/clear (E-7, E-9)", () => {
  // @covers FR-01.86
  it("the reset line is known and the start line with a new id ends the chat", () => {
    const s = session();
    s.addUserMessage("hello");
    feed(s, initLine(), resultLine());
    feed(s, { type: "conversation_reset" }, { type: "system", subtype: "background_tasks_changed" });
    expect(s.meta().unknownLines).toBe(0);
    const signal = s.feed(parseCliLine(JSON.stringify(initLine({ session_id: "99999999-2222-4333-8444-555555555555" }))));
    expect(signal).toMatchObject({ fatal: "session_switched" });
  });
});

describe("the lines the real CLI printed (recorded fixtures, CLI 2.1.353)", () => {
  const FIXTURE_ID = "00000000-0000-4000-8000-000000000001";
  const bound = () => { const s = new ChatSession("t1"); s.boundSessionId = FIXTURE_ID; return s; };

  // @covers FR-01.86
  it("compact: one quiet notice, no summary bubble, no unknown line, a message queued behind it stays queued", () => {
    const lines = fixtureLines("compact");
    const s = bound();
    s.addUserMessage("/compact");
    const initAt = lines.findIndex((l) => l.includes('"subtype":"init"'));
    for (const l of lines.slice(0, initAt + 1)) s.feed(parseCliLine(l));
    s.addUserMessage("a message sent while it compacts"); // queued
    for (const l of lines.slice(initAt + 1)) s.feed(parseCliLine(l));
    expect(s.items.filter((i) => i.kind === "notice").map((i) => (i as { text: string }).text)).toEqual(["Conversation compacted"]);
    expect(JSON.stringify(s.items)).not.toContain("This session is being continued");
    expect(queuedIds(s)).toEqual(["a message sent while it compacts"]);
    expect(s.meta()).toMatchObject({ status: "idle", unknownLines: 0 });
  });

  // @covers FR-01.86
  it("clear: every line is known and the start line with a new session id ends the chat", () => {
    const s = bound();
    s.addUserMessage("hello");
    const signals = fixtureLines("clear").map((l) => s.feed(parseCliLine(l)));
    expect(signals.filter((x) => x !== null)).toEqual([expect.objectContaining({ fatal: "session_switched" })]);
    expect(s.meta().unknownLines).toBe(0);
  });
});
