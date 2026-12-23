/*
 * chat-history-interrupted.test.ts - a conversation read from the session file that ends in a turn that was cut off
 * (FR-01.86). The lines are invented text in the shape of Claude's session JSONL.
 */
import { describe, expect, it } from "vitest";

import { mapHistory, type HistoryOptions } from "./chat-history.js";
import { ChatSession } from "./chat-session.js";
import type { ChatServerFrame } from "./chat-types.js";

const user = (content: unknown, over: Record<string, unknown> = {}) => ({ type: "user", timestamp: "2026-01-02T03:04:05.000Z", message: { role: "user", content }, ...over });
const asst = (content: unknown[]) => ({ type: "assistant", message: { id: "msg_1", role: "assistant", content } });
const text = (t: string) => ({ type: "text", text: t });
const tool = (id: string) => ({ type: "tool_use", id, name: "Read", input: { file_path: "a.txt" } });
const result = (id: string) => user([{ type: "tool_result", tool_use_id: id, content: "ok" }]);
const cut = (raw: unknown[], opts: HistoryOptions = {}) => mapHistory(raw.map((value, at) => ({ at, value })), opts).interrupted;

const said = (id: string, content: unknown[], stop_reason: string | null = null) => ({ type: "assistant", message: { id, role: "assistant", content, stop_reason } });
const thought = { type: "thinking", thinking: "hm" };

describe("Claude going on after it ended a turn, without a message of the user", () => {
  const ended = [user("q"), said("m1", [text("done")], "end_turn")];
  const notification = user("<task-notification>a task is done</task-notification>");
  const meta = user("a note of the CLI", { isMeta: true });

  // @covers FR-01.86
  it("is a cut off step, whatever woke it", () => {
    for (const wake of [notification, meta]) {
      expect(cut([...ended, wake, said("m2", [tool("a")], "tool_use")])).toBe(true);
      expect(cut([...ended, wake, said("m2", [text("looking")]), said("m2", [tool("a")])])).toBe(true);
      expect(cut([...ended, wake, said("m2", [tool("a")]), result("a")])).toBe(true);
    }
  });

  // @covers FR-01.86
  it("is cut off with only thinking so far", () => {
    for (const wake of [notification, meta]) expect(cut([...ended, wake, said("m2", [thought])])).toBe(true);
  });

  // @covers FR-01.86
  it("is finished when that turn ended too, one line per block", () => {
    expect(cut([...ended, notification, said("m2", [thought]), said("m2", [text("noted")], "end_turn")])).toBe(false);
    expect(cut([user("q"), said("m1", [text("done")], "end_turn"), said("m1", [thought])])).toBe(false); // the same message
  });
});

describe("a line of the CLI after a step that has its result", () => {
  // @covers FR-01.86
  it("stays cut off unless it is the user's stop", () => {
    const stepped = [user("q"), asst([tool("a")]), result("a")];
    for (const line of [{ type: "system", subtype: "compact_boundary" }, user("[Request cancelled]"), user("<task-notification>done</task-notification>")]) {
      expect(cut([...stepped, line])).toBe(true);
    }
    for (const stop of ["[Request interrupted by user]", "[Request interrupted by user for tool use]"]) expect(cut([...stepped, user([text(stop)])])).toBe(false);
  });
});

describe("a cut off last turn", () => {
  // @covers FR-01.86
  it("is a message nothing answered, with or without thinking behind it", () => {
    expect(cut([user("question")])).toBe(true);
    expect(cut([user("one"), asst([text("done")]), user("two")])).toBe(true);
    expect(cut([user("question"), asst([{ type: "thinking", thinking: "hm" }])])).toBe(true);
  });

  // @covers FR-01.86
  it("is a step without a result, also beside one that has its result", () => {
    expect(cut([user("q"), asst([text("looking"), tool("a")])])).toBe(true);
    expect(cut([user("q"), asst([tool("a"), tool("b")]), result("b")])).toBe(true);
  });

  // @covers FR-01.86
  it("is a finished step that Claude never replied to", () => {
    expect(cut([user("q"), asst([tool("a")]), result("a")])).toBe(true);
    expect(cut([user("q"), asst([text("looking"), tool("a")]), result("a"), asst([{ type: "thinking", thinking: "hm" }])])).toBe(true);
    expect(cut([user("q"), asst([tool("a")]), result("a"), { type: "system", subtype: "compact_boundary" }])).toBe(true);
  });

  // @covers FR-01.86
  it("is not an answered turn or an empty file", () => {
    expect(cut([user("q"), asst([text("a")])])).toBe(false);
    expect(cut([user("q"), asst([tool("a")]), result("a"), asst([text("done")])])).toBe(false);
    expect(cut([])).toBe(false);
  });

  // @covers FR-01.86
  it("is not a turn the user stopped: that one already reads \"Request interrupted\"", () => {
    expect(cut([user("q"), user([text("[Request interrupted by user]")])])).toBe(false);
    expect(cut([user("q"), asst([tool("a")]), result("a"), user([text("[Request interrupted by user for tool use]")])])).toBe(false);
  });

  // @covers FR-01.86
  it("is not a local command that printed its output", () => {
    expect(cut([user("<command-name>/cost</command-name>"), user("<local-command-stdout>1 USD</local-command-stdout>")])).toBe(false);
    expect(cut([user("<bash-input>ls</bash-input>"), user("<bash-stdout>a</bash-stdout><bash-stderr></bash-stderr>")])).toBe(false);
    expect(cut([{ type: "system", subtype: "local_command", content: "<command-name>/cost</command-name>" }, { type: "system", subtype: "local_command", content: "<local-command-stdout>x</local-command-stdout>" }])).toBe(false);
    expect(cut([user("<command-name>/cost</command-name>"), user("<local-command-stdout>x</local-command-stdout>"), user("and now?")])).toBe(true);
  });

  // @covers FR-01.86
  it("is a message right before an automatic compaction, but not a /compact the CLI answered", () => {
    const boundary = { type: "system", subtype: "compact_boundary" };
    expect(cut([user("q"), boundary])).toBe(true);
    expect(cut([user("q"), asst([text("a")]), boundary, user("<command-name>/compact</command-name>"), user("<local-command-stdout>Compacted</local-command-stdout>")])).toBe(false);
    expect(cut([user("q"), user([text("[Request interrupted by user]")]), boundary])).toBe(false);
  });

  // @covers FR-01.86
  it("is still cut off when a local command ran in the middle of the turn", () => {
    const local = [user("<command-name>/status</command-name>"), user("<local-command-stdout>fine</local-command-stdout>")];
    expect(cut([user("q"), asst([tool("a")]), ...local, result("a")])).toBe(true); // the result came after it
    expect(cut([user("q"), asst([tool("a")]), ...local])).toBe(true); // the step is still open
    expect(cut([user("q"), asst([tool("a")]), result("a"), ...local])).toBe(true); // the step was never replied to
    expect(cut([user("q"), ...local])).toBe(true); // the message itself was not answered
    expect(cut([user("q"), asst([text("done")]), ...local])).toBe(false);
  });

  // @covers FR-01.86
  it("keeps the result of a step that came in between a local command and its output", () => {
    const [command, output] = [user("<command-name>/status</command-name>"), user("<local-command-stdout>fine</local-command-stdout>")];
    expect(cut([user("q"), asst([tool("a")]), command, result("a"), output])).toBe(true);
  });

  // @covers FR-01.86
  it("is not a turn Claude ended itself, even with nothing but thinking to show for it", () => {
    const thinking = (stop_reason: string | null) => ({ type: "assistant", message: { id: "msg_2", role: "assistant", stop_reason, content: [{ type: "thinking", thinking: "hm" }] } });
    const step = [user("q"), asst([tool("a")]), result("a")];
    for (const reason of ["end_turn", "stop_sequence"]) {
      expect(cut([...step, thinking(reason)])).toBe(false);
      expect(cut([user("q"), thinking(reason)])).toBe(false);
      expect(cut([user("q"), thinking(reason), user("<command-name>/cost</command-name>"), user("<local-command-stdout>x</local-command-stdout>")])).toBe(false);
      expect(cut([user("q"), thinking(reason), user("and now?")])).toBe(true);
    }
    expect(cut([...step, thinking(null)])).toBe(true);
    expect(cut([...step, thinking("tool_use")])).toBe(true);
  });

  // @covers FR-01.86
  it("is never read from an older section, whose end is not the end of the file", () => {
    expect(cut([user("q")], { endsAtFileEnd: false })).toBe(false);
  });
});

describe("the chat that shows it", () => {
  const seeded = () => {
    const session = new ChatSession("t1", () => 1);
    const frames: ChatServerFrame[] = [];
    session.subscribe((f) => frames.push(f));
    session.seed([{ kind: "user", id: "h-0-0", text: "q", ts: 1 }], null, true);
    return { session, frames };
  };

  // @covers FR-01.86
  it("says so in the snapshot, and stops saying it when a turn runs", () => {
    const { session, frames } = seeded();
    expect(frames.at(-1)).toMatchObject({ type: "snapshot", meta: { interrupted: true } });
    session.setStatus("starting"); // a process that starts without a message is no new turn
    expect(session.meta().interrupted).toBe(true);
    session.setStatus("running");
    expect(session.meta().interrupted).toBeUndefined();
    expect(frames.at(-1)).toMatchObject({ type: "status" });
  });

  // @covers FR-01.86
  it("stops saying it when the user writes", () => {
    const { session, frames } = seeded();
    session.addUserMessage("again");
    expect(session.meta().interrupted).toBeUndefined();
    expect(frames.at(-1)).toMatchObject({ type: "status", meta: expect.not.objectContaining({ interrupted: true }) });
  });
});
