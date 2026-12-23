/*
 * chat-history-queued.test.ts — a message picked up mid-turn is an `attachment` line (FR-01.86, T-16). Synthetic lines in
 * the shape of Claude Code 2.1.357.
 */
import { describe, expect, it } from "vitest";

import { mapHistory } from "./chat-history.js";

const queued = (over: Record<string, unknown> = {}) => ({ type: "attachment", timestamp: "2026-01-02T03:04:05.000Z", attachment: { type: "queued_command", prompt: "a second thought", commandMode: "prompt", rowSource: "local", ...over } });
const texts = (lines: unknown[]) => mapHistory(lines.map((value, at) => ({ at, value }))).items.map((i) => (i.kind === "user" || i.kind === "assistant_text" ? i.text : i.kind));
const asst = (t: string) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: t }] } });

describe("a message Claude picked up in the middle of a turn", () => {
  // @covers FR-01.86
  it("is shown as a user message at its place, its attached images as on any sent message", () => {
    expect(texts([asst("one"), queued(), asst("two")])).toEqual(["one", "a second thought", "two"]);
    const [item] = mapHistory([{ at: 0, value: queued({ prompt: "look\n\n[Attached image: /p/img-1.png]" }) }]).items;
    expect(item).toMatchObject({ kind: "user", text: "look", images: ["img-1.png"], ts: Date.parse("2026-01-02T03:04:05.000Z") });
    expect(texts([queued({ rowSource: undefined, origin: { kind: "human" }, prompt: [{ type: "text", text: "from blocks" }] })])).toEqual(["from blocks"]);
  });

  // @covers FR-01.86
  it("leaves out hand-backs, task notifications and everything that cannot be told apart", () => {
    const not = [
      queued({ commandMode: "task-notification", prompt: "<task-notification>\n<task-id>x</task-id>\n</task-notification>" }),
      queued({ prompt: "<agent-message from=\"a1\">\n[Subagent hand-back] report\n</agent-message>" }),
      queued({ prompt: "Another Claude session sent a message while you were working:\nhi" }),
      queued({ prompt: "<cross-session-message from=\"x\">hi</cross-session-message>" }),
      queued({ prompt: "The coordinator sent a message while you were working:\nstop" }),
      queued({ isMeta: true }),
      queued({ origin: { kind: "coordinator" } }),
      queued({ rowSource: undefined }),
      queued({ commandMode: undefined }),
      { type: "attachment", attachment: { type: "hook_success", prompt: "no" } },
    ];
    expect(texts(not)).toEqual([]);
  });
});

describe("an explicit human origin", () => {
  // @covers FR-01.86
  it("is authoritative: a typed message that starts like a notification is kept, a non-human one is not", () => {
    const typed = "<task-notification> is what I typed";
    expect(texts([queued({ origin: { kind: "human" }, prompt: typed })])).toEqual([typed]);
    expect(texts([queued({ origin: { kind: "task-notification" }, prompt: typed })])).toEqual([]);
    expect(texts([queued({ prompt: typed })])).toEqual([]);
  });
});
