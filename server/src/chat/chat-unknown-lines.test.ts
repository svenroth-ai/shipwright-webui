/*
 * chat-unknown-lines.test.ts - the four lines the chat did not know (FR-01.86): a withdrawn request
 * (W-1 to W-3, W-a, W-b), a pull request and a notice (P-1, N-1, N-a, N-b, N-c), a repository change (V-1).
 */
import { describe, expect, it } from "vitest";

import { handleClientFrame, type FrameContext } from "./chat-frames.js";
import { measure } from "./chat-budget.js";
import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import { ChatRefusal, type ChatItem } from "./chat-types.js";

const feed = (s: ChatSession, o: unknown) => s.feed(parseCliLine(JSON.stringify(o)));
const ask = (s: ChatSession, requestId: string, toolName = "Write", input: Record<string, unknown> = { file_path: "a.txt" }) =>
  feed(s, { type: "control_request", request_id: requestId, request: { subtype: "can_use_tool", tool_name: toolName, input } });
const cancel = (s: ChatSession, requestId: string) => feed(s, { type: "control_cancel_request", request_id: requestId });
const notices = (s: ChatSession) => s.items.filter((i): i is Extract<ChatItem, { kind: "notice" }> => i.kind === "notice");
const published = (over: Record<string, unknown> = {}) => ({ type: "system", subtype: "code_change_published", provider: "github", url: "https://github.com/o/r/pull/12", repo: "o/r", identifier: "12", action: "created", ...over });
const notification = (over: Record<string, unknown> = {}) => ({ type: "system", subtype: "notification", key: "hook", text: "A hook failed", priority: "low", ...over });

function frameCtx(session: ChatSession, written: string[]): FrameContext {
  return { session, ensureProcess: async () => undefined, write: (l) => written.push(l), imageOk: () => true, hasProcess: () => true, end: () => undefined };
}

describe("a withdrawn request (W)", () => {
  // @covers FR-01.86
  it.each([["Write", "permission"], ["AskUserQuestion", "question"], ["ExitPlanMode", "plan"]])("control_cancel_request marks the open %s request withdrawn and it no longer counts as pending", (tool, kind) => {
    const s = new ChatSession("t1");
    ask(s, "r1", tool);
    expect(s.hasPending()).toBe(true);
    cancel(s, "r1");
    expect(s.getItem("req:r1")).toMatchObject({ kind, state: "withdrawn" });
    expect(s.hasPending()).toBe(false);
  });

  // @covers FR-01.86
  it("an unknown id is ignored, and a cancel line without an id is a diagnostic", () => {
    const s = new ChatSession("t1");
    ask(s, "r1");
    cancel(s, "nobody");
    expect(s.getItem("req:r1")).toMatchObject({ state: "pending" });
    expect(s.items).toHaveLength(1);
    expect(parseCliLine('{"type":"control_cancel_request"}')).toMatchObject({ kind: "diagnostic" });
  });

  // @covers FR-01.86
  it("answer then cancel: the answer was written and the item keeps its state", async () => {
    const s = new ChatSession("t1");
    const written: string[] = [];
    ask(s, "r1");
    await handleClientFrame(frameCtx(s, written), { type: "permission", id: "req:r1", decision: "allow" });
    cancel(s, "r1");
    expect(written).toHaveLength(1);
    expect(s.getItem("req:r1")).toMatchObject({ state: "allowed" });
  });

  // @covers FR-01.86
  it("cancel then answer (a second tab answering late): refused as already decided and nothing is written", async () => {
    const s = new ChatSession("t1");
    const written: string[] = [];
    ask(s, "r1");
    cancel(s, "r1");
    await expect(handleClientFrame(frameCtx(s, written), { type: "permission", id: "req:r1", decision: "allow" })).rejects.toMatchObject({ code: "already_decided" });
    expect(written).toEqual([]);
  });

  // @covers FR-01.86
  it("stop marks every open request withdrawn itself; the cancel line that follows changes nothing", () => {
    const s = new ChatSession("t1");
    ask(s, "r1");
    ask(s, "r2", "ExitPlanMode");
    s.interrupt();
    cancel(s, "r1");
    expect(s.items.map((i) => (i as { state?: string }).state)).toEqual(["withdrawn", "withdrawn"]);
  });

  // @covers FR-01.86
  it("the turn's end and the session's end still expire what is open", () => {
    const s = new ChatSession("t1");
    ask(s, "r1");
    feed(s, { type: "result", subtype: "success" });
    expect(s.getItem("req:r1")).toMatchObject({ state: "expired" });
    ask(s, "r2");
    s.end("process_ended");
    expect(s.getItem("req:r2")).toMatchObject({ state: "expired" });
    expect(() => s.decidePermission("req:r2", "allow")).toThrow(ChatRefusal);
  });
});

describe("a pull request line (P)", () => {
  // @covers FR-01.86
  it("becomes one quiet notice with a server-decided link, once per address and action", () => {
    const s = new ChatSession("t1");
    feed(s, published());
    feed(s, published());
    feed(s, published({ action: "pushed" }));
    expect(notices(s)).toEqual([
      expect.objectContaining({ level: "info", text: "Pull request created: o/r #12 (github)", href: "https://github.com/o/r/pull/12" }),
      expect.objectContaining({ text: "Pull request pushed: o/r #12 (github)", href: "https://github.com/o/r/pull/12" }),
    ]);
  });

  // @covers FR-01.86
  it.each([
    ["http://github.com/o/r/pull/1", "http://github.com/o/r/pull/1"],
    ["https://user:secret@github.com/o/r/pull/1", "https://github.com/o/r/pull/1"],
    ["not an address", "not an address"],
    ["javascript:alert(1)", "javascript:alert(1)"],
    ["https://claude.ai/code/session_abc", "[address]"],
    ["https://x.claude.ai./code/session_abc", "[address]"],
  ])("no link for %s: the address is text without sign-in data", (url, shown) => {
    const s = new ChatSession("t1");
    feed(s, published({ url }));
    const n = notices(s)[0]!;
    expect(n.href).toBeUndefined();
    expect(n.text).toBe(`Pull request created: o/r #12 (github) ${shown}`);
    expect(n.text).not.toContain("secret");
  });

  // @covers FR-01.86
  it.each([
    ["https://user:pa/ss@host/o/r"],
    ["https://user:pa ss@ho st/x"],
    ["https://example.com/r?u=https://claude.ai/code/session_abc"],
    ["https://example.com/r?u=https%3A%2F%2Fclaude%2Eai%2Fcode%2Fsession_abc"],
    ["http://example.com/?u=cla\u0007ude.ai/code/session_abc"],
    ["clau\u202Ede.ai/code/session_x"],
  ])("neither a link nor its text for %s", (url) => {
    const s = new ChatSession("t1");
    feed(s, published({ url }));
    const n = notices(s)[0]!;
    expect(n.href).toBeUndefined();
    expect(n.text).toBe("Pull request created: o/r #12 (github) [address]");
    expect(JSON.stringify(n)).not.toMatch(/user|pa[/ ]|ss@|claude|session_abc/);
  });

  // @covers FR-01.86
  it.each([
    ["https://github.com/o/claude.ai-docs/pull/3"],
    ["https://github.com/o/myclaude.ai/pull/3"],
  ])("keeps the link for %s, where claude.ai is only part of a name", (url) => {
    const s = new ChatSession("t1");
    feed(s, published({ url }));
    expect(notices(s)[0]!.href).toBe(url);
  });

  // @covers FR-01.86
  it("an address over 2048 characters is never linked, only shown clipped", () => {
    const s = new ChatSession("t1");
    feed(s, published({ url: `https://github.com/${"a".repeat(3000)}` }));
    const n = notices(s)[0]!;
    expect(n.href).toBeUndefined();
    expect(n.text.length).toBeLessThan(400);
  });

  // @covers FR-01.86
  it("control and direction characters are stripped from every field, and a line without an address is ignored", () => {
    const s = new ChatSession("t1");
    feed(s, published({ repo: "o/\u202Er\u0007", identifier: 7, provider: "gitlab" }));
    expect(notices(s)[0]!.text).toBe("Merge request created: o/r #7 (gitlab)");
    expect(parseCliLine(JSON.stringify(published({ url: undefined })))).toMatchObject({ kind: "ignored" });
  });

  // @covers FR-01.86
  it("shows at most 20 per session, then nothing; a new session starts over", () => {
    const s = new ChatSession("t1");
    for (let i = 0; i < 30; i++) feed(s, published({ url: `https://github.com/o/r/pull/${i}` }));
    expect(notices(s)).toHaveLength(20);
    s.end("process_ended");
    s.revive();
    feed(s, published({ url: "https://github.com/o/r/pull/0" }));
    expect(notices(s)).toHaveLength(21);
  });

  // @covers FR-01.86
  it("the link counts towards the session's size budget", () => {
    expect(measure({ kind: "notice", id: "n", level: "info", text: "ab", href: "https://x" })).toBe(11);
  });
});

describe("a notice for the user (N) and a repository change (V)", () => {
  // @covers FR-01.86
  it("shows the text once per key without the terminal hint and with addresses redacted", () => {
    const s = new ChatSession("t1");
    feed(s, notification({ text: "A hook\u202E failed\nsee https://example.com/x · ctrl+o to view" }));
    feed(s, notification({ text: "another text, same key" }));
    expect(notices(s)).toEqual([expect.objectContaining({ level: "info", text: "A hook failed see [address]" })]);
  });

  // @covers FR-01.86
  it("strips the hint before clipping, keys a notice without a key on its text and drops an empty one", () => {
    const s = new ChatSession("t1");
    feed(s, notification({ key: undefined, text: "same" }));
    feed(s, notification({ key: undefined, text: "same" }));
    feed(s, notification({ key: "k2", text: `${"x".repeat(600)} · ctrl+o to view` }));
    feed(s, notification({ key: "k3", text: "\u0007 · ctrl+o to view" }));
    feed(s, notification({ key: "k4", text: undefined }));
    expect(notices(s).map((n) => n.text)).toEqual(["same", `${"x".repeat(500)}...`]);
  });

  // @covers FR-01.86
  it("tells two keys apart that share their first 200 characters", () => {
    const s = new ChatSession("t1");
    feed(s, notification({ key: `${"k".repeat(300)}a`, text: "one" }));
    feed(s, notification({ key: `${"k".repeat(300)}b`, text: "two" }));
    expect(notices(s).map((n) => n.text)).toEqual(["one", "two"]);
  });

  // @covers FR-01.86
  it("shows at most 20 and then nothing", () => {
    const s = new ChatSession("t1");
    for (let i = 0; i < 30; i++) feed(s, notification({ key: `k${i}` }));
    expect(notices(s)).toHaveLength(20);
  });

  // @covers FR-01.86
  it("a repository change adds nothing and raises no warning", () => {
    const s = new ChatSession("t1");
    feed(s, { type: "system", subtype: "vcs_state_changed", kind: "commit", branch: "main", cwd: "/x" });
    expect(s.items).toEqual([]);
    expect(s.meta().unknownLines).toBe(0);
  });
});
