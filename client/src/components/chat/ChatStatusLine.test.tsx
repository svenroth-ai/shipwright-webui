/*
 * ChatStatusLine — the one line that says something is happening (FR-01.86, R-6, R-7, R-8).
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { ChatFeed } from "./ChatFeed";
import { ChatStatusLine } from "./ChatStatusLine";
import { COMPACTING_TEXT, formatElapsed, liveStep } from "./chatLiveStep";
import { useImagePreviews } from "./chatImages";

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "styles", "chat.css"), "utf8");
const user: ChatItem = { kind: "user", id: "u", text: "hi", ts: 1 };
const bash = (status: "running" | "done" = "running"): ChatItem => ({ kind: "tool", id: "b", name: "Bash", input: { command: "npm test" }, status });
const previews = { urlFor: () => undefined, add: () => undefined } as unknown as ReturnType<typeof useImagePreviews>;

function feed(items: ChatItem[], over: Partial<Parameters<typeof ChatFeed>[0]> = {}) {
  return <ChatFeed items={items} running ready active previews={previews} onAnswer={vi.fn()} onPlan={vi.fn()} {...over} />;
}

describe("liveStep: the one step the line names", () => {
  // @covers FR-01.86
  it("compaction first, then the last running tool without a task, then thinking, then the activity text, else Working", () => {
    expect(liveStep([user, bash()], "x", true)).toBe(COMPACTING_TEXT);
    expect(liveStep([user, bash()], "x", false)).toBe("Run npm test");
    expect(liveStep([user, { kind: "thinking", id: "t", text: "", done: false }], null, false)).toBe("Thinking");
    expect(liveStep([user, bash("done")], "Writing a.ts", false)).toBe("Writing a.ts");
    expect(liveStep([user], null, undefined)).toBe("Working");
  });

  // @covers FR-01.86
  it("a thinking item whose text already streams is shown as a reply, so the line does not say Thinking", () => {
    expect(liveStep([user, { kind: "thinking", id: "t", text: "Noted", done: false }], null, false)).toBe("Working");
  });

  // @covers FR-01.86
  it("a running tool wins over a newer unfinished thinking item; thinking is only the fallback", () => {
    const thinking: ChatItem = { kind: "thinking", id: "t", text: "", done: false };
    expect(liveStep([user, bash(), thinking], null, false)).toBe("Run npm test");
    expect(liveStep([user, bash("done"), thinking], null, false)).toBe("Thinking");
  });

  // @covers FR-01.86
  it("a message sent mid-turn (queued) or a remote one does not end the scan: the running tool is still named", () => {
    const queued: ChatItem = { kind: "user", id: "q", text: "also this", ts: 2, queued: true };
    const remote: ChatItem = { kind: "user", id: "r", text: "from the phone", ts: 3, remote: true };
    expect(liveStep([user, bash(), queued], null, false)).toBe("Run npm test");
    expect(liveStep([user, bash(), remote], null, false)).toBe("Run npm test");
  });

  // @covers FR-01.86
  it("an agent or a shell (a tool with a task) is the strip's, never the status line's; a step of an earlier turn is not named", () => {
    const agent: ChatItem = { kind: "tool", id: "a", name: "Agent", input: {}, status: "running", task: { taskId: "k", type: "agent", description: "Check", status: "running" } };
    expect(liveStep([user, agent], null, false)).toBe("Working");
    expect(liveStep([bash(), user], null, false)).toBe("Working");
  });

  // @covers FR-01.86
  it("the elapsed time reads m:ss, minutes are not capped, and a negative time is zero", () => {
    expect([0, 999, 1000, 65_000, 4_503_000, -5000].map(formatElapsed)).toEqual(["0:00", "0:00", "0:01", "1:05", "75:03", "0:00"]);
  });
});

describe("the status line in the feed", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(100_000); });
  afterEach(() => vi.useRealTimers());

  // @covers FR-01.86
  it("names the running step and counts the time from the server's start; only the step is in the live region", () => {
    render(feed([user, bash()], { turnStartedAt: 95_000 }));
    expect(screen.getByTestId("chat-working")).toBeInTheDocument();
    expect(screen.getByTestId("chat-status-step")).toHaveTextContent("Run npm test");
    expect(screen.getByTestId("chat-status-step")).toHaveAttribute("title", "Run npm test");
    expect(screen.getByTestId("chat-status-time")).toHaveTextContent("0:05");
    expect(screen.getByTestId("chat-status-time")).toHaveAttribute("aria-hidden", "true");
    // the time sits in the live region but is hidden from assistive technology (R-8), so a tick is never announced
    expect(screen.getByTestId("chat-status-step").closest("[role=status]")).not.toBeNull();
    act(() => { vi.advanceTimersByTime(3000); });
    expect(screen.getByTestId("chat-status-time")).toHaveTextContent("0:08");
  });

  // @covers FR-01.86
  it("a page whose clock differs from the server's still shows the server's elapsed time, and a reload does not restart it", () => {
    render(feed([user, bash()], { turnStartedAt: 40_000, clockSkew: -30_000 })); // the server's clock reads 30 s behind: now is 70 000 there
    expect(screen.getByTestId("chat-status-time")).toHaveTextContent("0:30");
  });

  // @covers FR-01.86
  it("one place names the running step: the live block, and the running group is not in the feed (R-7, O-8)", () => {
    render(feed([user, bash()], { turnStartedAt: 99_000 }));
    expect(screen.getAllByText(/npm test/)).toHaveLength(1);
    expect(screen.queryByTestId("chat-activity")).toBeNull();
    expect(screen.getByTestId("chat-live").contains(screen.getByTestId("chat-working"))).toBe(true);
    expect(screen.getByTestId("chat-live")).not.toHaveAttribute("data-empty");
  });

  // @covers FR-01.86
  it("a queued message after the running group causes no double display: the group stays out of the feed by its own state (fix round 1)", () => {
    const queued: ChatItem = { kind: "user", id: "q", text: "next", ts: 2, queued: true };
    render(feed([user, bash(), queued], { turnStartedAt: 99_000 }));
    expect(screen.queryByTestId("chat-activity")).toBeNull();
    expect(screen.getAllByText(/npm test/)).toHaveLength(1);
  });

  // @covers FR-01.86
  it("an open question or plan card never hides the finished steps before it, also after a reload mid-turn (fix round 2)", () => {
    const read: ChatItem = { kind: "tool", id: "r", name: "Read", input: { file_path: "/a.md" }, status: "done" };
    const askTool: ChatItem = { kind: "tool", id: "a", name: "AskUserQuestion", input: {}, status: "running" };
    const question: ChatItem = { kind: "question", id: "q", questions: [{ question: "Colour?", options: [{ label: "Red" }] }], state: "pending" };
    const { unmount } = render(feed([user, read, askTool, question]));
    expect(screen.getByTestId("chat-activity")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-working")).toBeNull();
    unmount();
    const planTool: ChatItem = { kind: "tool", id: "p", name: "ExitPlanMode", input: {}, status: "running" };
    const plan: ChatItem = { kind: "plan", id: "pl", plan: "1. do", input: {}, state: "pending" };
    render(feed([user, read, planTool, plan], { turnStartedAt: 1 }));
    expect(screen.getByTestId("chat-activity")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("a message queued after an open question card shows no status line and no step for the card's tool (fix round 4)", () => {
    const askTool: ChatItem = { kind: "tool", id: "a", name: "AskUserQuestion", input: {}, status: "running" };
    const question: ChatItem = { kind: "question", id: "q", questions: [{ question: "Colour?", options: [{ label: "Red" }] }], state: "pending" };
    const queued: ChatItem = { kind: "user", id: "u2", text: "next", ts: 3, queued: true };
    render(feed([user, askTool, question, queued]));
    expect(screen.queryByTestId("chat-working")).toBeNull();
    expect(screen.queryByTestId("chat-status-sign")).toBeNull();
  });

  // @covers FR-01.86
  it("liveStep does not name a card tool as the step", () => {
    const askTool: ChatItem = { kind: "tool", id: "a", name: "AskUserQuestion", input: {}, status: "running" };
    expect(liveStep([user, askTool], null, false)).toBe("Working");
  });

  // @covers FR-01.86
  it("a finished group is never hidden, even as the last row of a running turn", () => {
    render(feed([user, bash("done")], { running: true }));
    expect(screen.getByTestId("chat-activity")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("the finished group appears in the feed once the turn is done and the block paints nothing (O-8)", () => {
    render(feed([user, bash("done")], { running: false }));
    expect(screen.getByTestId("chat-activity")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-working")).toBeNull();
    expect(screen.getByTestId("chat-live")).toHaveAttribute("data-empty", "");
  });

  // @covers FR-01.86
  it("the step is replaced by the next one, never listed below it", () => {
    const { rerender } = render(feed([user, bash()]));
    rerender(feed([user, bash("done"), { kind: "thinking", id: "t", text: "", done: false }]));
    expect(screen.getAllByTestId("chat-status-step")).toHaveLength(1);
    expect(screen.getByTestId("chat-status-step")).toHaveTextContent("Thinking");
  });

  // @covers FR-01.86
  it("says that the conversation is being compacted, also when no turn runs, and goes when it is over", () => {
    const { rerender } = render(feed([user], { running: false, compacting: true, turnStartedAt: 99_000 }));
    expect(screen.getByTestId("chat-status-step")).toHaveTextContent("Compacting the conversation");
    rerender(feed([user], { running: false, compacting: false }));
    expect(screen.queryByTestId("chat-working")).toBeNull();
  });

  // @covers FR-01.86
  it("the live region exists before the turn starts, stays the same element, and carries the first step", () => {
    const { rerender } = render(feed([user], { running: false }));
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();
    expect(screen.queryByTestId("chat-working")).toBeNull();
    rerender(feed([user]));
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toContainElement(screen.getByTestId("chat-status-step"));
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  // @covers FR-01.86
  it("is there only while a turn runs, and not while an inline question waits for the person", () => {
    const { rerender } = render(feed([user], { running: false }));
    expect(screen.queryByTestId("chat-working")).toBeNull();
    const q: ChatItem = { kind: "question", id: "q", questions: [{ question: "A?", options: [{ label: "x" }] }], state: "pending" };
    rerender(feed([user, q]));
    expect(screen.queryByTestId("chat-working")).toBeNull();
  });
});

describe("the status line without motion", () => {
  // @covers FR-01.86
  it("renders complete without a time when the start is unknown, and the sign turns only where motion is allowed", () => {
    render(<ChatStatusLine step="Working" />);
    expect(screen.getByTestId("chat-status-step")).toHaveTextContent("Working");
    expect(screen.queryByTestId("chat-status-time")).toBeNull();
    expect(screen.getByTestId("chat-status-sign")).toHaveAttribute("aria-hidden", "true");
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.chat-loading-dots > span \{ animation: chat-loading-fade/);
    expect(screen.getByTestId("chat-status-sign").children).toHaveLength(3);
  });

  // @covers FR-01.86
  it("one line cut with an ellipsis; the time never shrinks", () => {
    expect(css).toMatch(/\.chat-status-step \{[^}]*text-overflow: ellipsis; white-space: nowrap;/);
    expect(css).toMatch(/\.chat-status-time \{ flex-shrink: 0;/);
  });
});

// @covers FR-01.86
it("centres only initial connection and pins the first turn above the composer", () => {
  const { rerender } = render(feed([], { running: false, loading: { text: "Connecting…", id: "chat-connecting" } }));
  expect(screen.getByTestId("chat-live")).toHaveAttribute("data-centered");
  expect(screen.getByTestId("chat-connecting")).toHaveTextContent("Connecting");
  expect(screen.queryByTestId("chat-empty")).toBeNull();
  rerender(feed([], { running: false, loading: { text: "Starting…", id: "chat-starting" } }));
  expect(screen.getByTestId("chat-live")).not.toHaveAttribute("data-centered");
  rerender(feed([user]));
  expect(screen.getByTestId("chat-live")).not.toHaveAttribute("data-centered");
  const replied: ChatItem = {kind:"assistant_text",id:"reply",text:"Here is an answer.",done:true};
  rerender(feed([user,replied]));
  expect(screen.getByTestId("chat-live")).not.toHaveAttribute("data-centered");
  expect(screen.getByTestId("chat-feed").nextElementSibling).toBe(screen.getByTestId("chat-live"));
  expect(screen.getAllByTestId("chat-status-sign")).toHaveLength(1);
});

// @covers FR-01.86
it("does not animate while a permission card waits for the user", () => {
  const permission: ChatItem = { kind:"permission",id:"p",toolName:"Bash",input:{},state:"pending" };
  render(feed([user, permission], { running:true }));
  expect(screen.queryByTestId("chat-status-sign")).toBeNull();
});
