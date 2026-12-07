/*
 * The inbox row of an assistant session notice (assistant-sessions WU 4A2,
 * brief 4b): interrupted ("start it again") and idle (the reaper's hint with
 * the time it will close the session). Informational notices, never typed
 * into a session.
 */
import { describe, expect, it } from "vitest";

import type { AssistantSessionInboxItem } from "../../lib/externalApi";
import { inboxItemKey } from "./InboxCard";
import { inboxRowModel } from "./inboxRowModel";

const item = (over: Partial<AssistantSessionInboxItem> = {}): AssistantSessionInboxItem => ({
  kind: "assistant_session",
  taskId: "t1",
  sessionUuid: "s1",
  taskTitle: "Weekly plan",
  assistant: "planner",
  noticeKind: "interrupted",
  resumable: true,
  at: "2026-12-01T10:00:00.000Z",
  ...over,
});

describe("inbox: assistant session notices", () => {
  // @covers FR-01.10
  it("an interrupted session is a notice that says it is not started again by itself", () => {
    const m = inboxRowModel(item());
    expect(m.filter).toBe("notices");
    expect(m.chip).toEqual({ label: "interrupted", tone: "notice" });
    expect(m.textLabel).toBe("Session interrupted");
    expect(m.text).toMatch(/planner's session for "Weekly plan" was interrupted/);
    expect(m.text).toMatch(/not started again by itself/);
    expect(m.answeredInTerminal).toBe(false);
    expect(inboxItemKey(item())).toBe("as-t1");
  });

  // @covers FR-01.10
  it("an interrupted session no assistant can resume says to finish or close the task, never to start it again", () => {
    const m = inboxRowModel(item({ assistant: null, resumable: false }));
    expect(m.text).toMatch(/cannot be resumed here/);
    expect(m.text).toMatch(/Finish or close the task\.$/);
    expect(m.text).not.toMatch(/start it again|unknown/);
  });

  // @covers FR-01.10
  it("an idle session names when it will be closed", () => {
    const m = inboxRowModel(item({ noticeKind: "idle", assistant: null }));
    expect(m.chip.label).toBe("idle");
    expect(m.text).toMatch(/^An assistant's session .* will be closed at .+ unless you open the task\.$/);
  });
});

describe("a waiting work session (FR-01.82)", () => {
  // @covers FR-01.82
  it("is something to answer in the terminal, never something to start again", () => {
    const model = inboxRowModel({ kind: "assistant_session", taskId: "t", sessionUuid: "s", taskTitle: "Fix it", assistant: "Ada", noticeKind: "waiting", resumable: false, at: "2026-12-07T10:00:00Z" });
    expect(model).toMatchObject({ filter: "awaiting", answeredInTerminal: true, chip: { label: "Waiting for you" } });
    expect(model.text).not.toMatch(/start|resume/i);
  });
});
