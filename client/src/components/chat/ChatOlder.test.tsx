/*
 * The offer for older messages: the pages hook (chain rule, states) and the section above the conversation (FR-01.86).
 */
import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { ChatFeed } from "./ChatFeed";
import { ChatOlderControl } from "./ChatOlder";
import { ImagePreviews } from "./chatImages";
import { applyFrame, INITIAL_CHAT_STATE, socketOpened } from "./chatReducer";
import { useOlderPages, type OlderPages } from "./useOlderPages";

const user = (id: string): ChatItem => ({ kind: "user", id, text: id, ts: 1 });
const tool = (id: string): ChatItem => ({ kind: "tool", id, name: "Bash", input: { command: id }, status: "done", result: "ok" });
const meta = { taskId: "t1", status: "idle" as const, model: null, mode: null, sessionId: null, unknownLines: 0 };

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
afterEach(() => vi.unstubAllGlobals());

describe("the snapshot and the chain of older pages", () => {
  // @covers FR-01.86
  it("takes olderBefore and olderToken from a snapshot; an absent pair is nothing older", () => {
    const open = socketOpened(INITIAL_CHAT_STATE);
    const got = applyFrame(open, { type: "snapshot", seq: 0, meta, items: [], olderBefore: 500, olderToken: "abc" });
    expect([got.olderBefore, got.olderToken]).toEqual([500, "abc"]);
    expect(applyFrame(socketOpened(got), { type: "snapshot", seq: 0, meta, items: [] }).olderBefore).toBeNull();
  });
});

function setup(replies: Array<() => Promise<Response>>) {
  const fetchFn = vi.fn(async () => replies.shift()!());
  vi.stubGlobal("fetch", fetchFn);
  const hook = renderHook(({ before, token }: { before: number | null; token: string | null }) => useOlderPages("t1", before, token), { initialProps: { before: 900 as number | null, token: "tk" as string | null } });
  const load = async () => { act(() => hook.result.current.load()); await flush(); };
  return { fetchFn, hook, load };
}

describe("useOlderPages", () => {
  // @covers FR-01.86
  it("posts the cursor and the token and puts each section above the ones it has", async () => {
    const s = setup([async () => answer(200, { items: [user("b")], before: 400 }), async () => answer(200, { items: [user("a")], before: null })]);
    await s.load();
    expect(s.fetchFn).toHaveBeenCalledWith("/api/chat/t1/older", expect.objectContaining({ method: "POST", body: JSON.stringify({ before: 900, token: "tk" }) }));
    expect(s.hook.result.current.before).toBe(400);
    await s.load();
    expect(s.hook.result.current.pages.flat().map((i) => i.id)).toEqual(["a", "b"]);
    expect(s.hook.result.current.before).toBeNull();
  });

  // @covers FR-01.86
  it("a snapshot with the same pair keeps the sections, another pair discards them", async () => {
    const s = setup([async () => answer(200, { items: [user("a")], before: 400 })]);
    await s.load();
    s.hook.rerender({ before: 900, token: "tk" });
    expect(s.hook.result.current.pages).toHaveLength(1);
    s.hook.rerender({ before: 1200, token: "tk" });
    expect(s.hook.result.current.pages).toEqual([]);
    expect(s.hook.result.current.before).toBe(1200);
  });

  // @covers FR-01.86
  it("ignores an answer for a chain that is no longer current", async () => {
    let release!: (r: Response) => void;
    const s = setup([() => new Promise<Response>((r) => { release = r; })]);
    act(() => s.hook.result.current.load());
    s.hook.rerender({ before: 1200, token: "other" });
    release(answer(200, { items: [user("stale")], before: null }));
    await flush();
    expect(s.hook.result.current.pages).toEqual([]);
    expect(s.hook.result.current.before).toBe(1200);
    expect(s.hook.result.current.status).toBe("idle");
  });

  // @covers FR-01.86
  it("drops an answer for an earlier cursor of the same conversation, and measures no anchor for it", async () => {
    let release!: (r: Response) => void;
    const s = setup([async () => answer(200, { items: [user("b")], before: 400 }), () => new Promise<Response>((r) => { release = r; })]);
    await s.load();
    act(() => s.hook.result.current.load()); // asks for what ends at 400
    s.hook.rerender({ before: 1200, token: "other" });
    s.hook.rerender({ before: 900, token: "tk" }); // back again: the same chain, standing at 900
    const measure = vi.fn();
    s.hook.result.current.beforeCommit.current = measure;
    release(answer(200, { items: [user("stale")], before: null }));
    await flush();
    expect(s.hook.result.current).toMatchObject({ pages: [], before: 900, status: "idle" });
    expect(measure).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("says failed and keeps the offer on an error answer or none; one click is one request", async () => {
    let release!: (r: Response) => void;
    const s = setup([() => new Promise<Response>((r) => { release = r; }), async () => { throw new Error("offline"); }]);
    act(() => s.hook.result.current.load());
    act(() => s.hook.result.current.load());
    expect(s.fetchFn).toHaveBeenCalledTimes(1);
    expect(s.hook.result.current.status).toBe("loading");
    release(answer(503, { error: "history_timeout" }));
    await flush();
    expect(s.hook.result.current).toMatchObject({ status: "failed", before: 900 });
    await s.load();
    expect(s.hook.result.current.status).toBe("failed");
  });

  // @covers FR-01.86
  it("drops the sections and withdraws the offer when the history changed", async () => {
    const s = setup([async () => answer(200, { items: [user("a")], before: 400 }), async () => answer(409, { error: "history_changed" })]);
    await s.load();
    await s.load();
    expect(s.hook.result.current).toMatchObject({ status: "changed", pages: [], before: null });
  });

  // @covers FR-01.86
  it("says nothing to show and keeps the offer for an empty section", async () => {
    const s = setup([async () => answer(200, { items: [], before: 100 })]);
    await s.load();
    expect(s.hook.result.current).toMatchObject({ status: "nothing", before: 100, pages: [] });
  });
});

const older = (over: Partial<OlderPages>): OlderPages => ({ pages: [], status: "idle", before: 10, load: vi.fn(), beforeCommit: { current: () => undefined }, ...over });

describe("the control and the section", () => {
  // @covers FR-01.86
  it.each([
    ["idle", "Show older messages", null],
    ["loading", "Loading older messages...", null],
    ["failed", "Try again", "Older messages could not be loaded."],
    ["nothing", "Show older messages", "Nothing to show in this part."],
  ] as const)("in the state %s", (status, label, note) => {
    render(<ChatOlderControl older={older({ status })} />);
    expect(screen.getByTestId("chat-older-button")).toHaveTextContent(label);
    if (note) expect(screen.getByTestId("chat-older-note")).toHaveTextContent(note);
    else expect(screen.queryByTestId("chat-older-note")).toBeNull();
    expect(screen.getByTestId("chat-older-button").getAttribute("aria-disabled")).toBe(status === "loading" ? "true" : null);
    expect(screen.getByTestId("chat-older-button")).not.toBeDisabled(); // a disabled control would drop the focus
  });

  // @covers FR-01.86
  it("an empty section that reaches the beginning says so and offers nothing more @FR-01.86", async () => {
    const s = setup([async () => answer(200, { items: [], before: null })]);
    await s.load();
    expect(s.hook.result.current).toMatchObject({ status: "nothing", before: null });
    render(<ChatOlderControl older={s.hook.result.current} />);
    expect(screen.getByTestId("chat-older-note")).toHaveTextContent("Nothing to show in this part.");
    expect(screen.queryByTestId("chat-older-button")).toBeNull();
  });

  // @covers FR-01.86
  it("disappears at the beginning, and says so when the history changed", () => {
    const { container, rerender } = render(<ChatOlderControl older={older({ before: null })} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ChatOlderControl older={older({ before: null, status: "changed" })} />);
    expect(screen.getByTestId("chat-older-note")).toHaveTextContent("The history changed");
    expect(screen.queryByTestId("chat-older-button")).toBeNull();
  });

  // @covers FR-01.86
  it("stands above the conversation and never merges an activity group across the seam", () => {
    render(<ChatFeed items={[tool("h-9-0")]} running={false} ready active previews={new ImagePreviews("t1")} older={older({ pages: [[tool("h-1-0")]] })} onAnswer={vi.fn()} onPlan={vi.fn()} />);
    const groups = screen.getAllByTestId("chat-activity");
    expect(groups).toHaveLength(2);
    expect(screen.getByTestId("chat-older-section")).toContainElement(groups[0]!);
    expect(screen.getByTestId("chat-older").compareDocumentPosition(groups[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
