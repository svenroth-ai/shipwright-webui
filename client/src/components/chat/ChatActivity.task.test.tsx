/*
 * The agent step, the running strip and the working line (FR-01.86: AC 8 to 11).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatItem, ChatTask } from "../../types/chatWire";
import { ChatActivity } from "./ChatActivity";
import { ChatFeed } from "./ChatFeed";
import { ChatRunning, runningEntries } from "./ChatRunning";
import { groupInfo, toolLine } from "./chatToolSummary";
import type { ImagePreviews } from "./chatImages";

const task = (over: Partial<ChatTask> = {}): ChatTask => ({ taskId: "k1", type: "agent", description: "Check the readme", status: "running", ...over });
const agent = (over: Partial<Extract<ChatItem, { kind: "tool" }>> = {}): Extract<ChatItem, { kind: "tool" }> => ({ kind: "tool", id: "toolu_1", name: "Agent", input: { description: "Input words" }, status: "running", task: task(), ...over });
const previews: ImagePreviews = { urlFor: () => null } as unknown as ImagePreviews;

describe("Agent tool line and agent step", () => {
  // @covers FR-01.86
  it("knows Agent beside Task and prefers the description the CLI reported", () => {
    expect(toolLine({ name: "Agent", input: { description: "From input" }, status: "running" })).toBe("Running a sub-agent: From input");
    expect(toolLine({ name: "Agent", input: { description: "From input" }, status: "done", task: task({ description: "From task" }) })).toBe("Ran a sub-agent: From task");
    expect(groupInfo([agent()], true)).toMatchObject({ running: true, headline: "Working..." }); // the strip names the running agent, the headline does not (R-7)
  });

  // @covers FR-01.86
  it("a running agent step shows the agent symbol, its last tool and step count", () => {
    render(<ChatActivity items={[agent({ task: task({ lastTool: "Read", toolUses: 2 }) })]} live />);
    fireEvent.click(screen.getByRole("button", { name: /Working/ }));
    expect(screen.getByTestId("chat-task-agent")).toBeInTheDocument();
    expect(screen.getByTestId("chat-task-progress")).toHaveTextContent("Read, 2 steps");
  });

  // @covers FR-01.86
  it("a finished agent step opens to what it returned as formatted text, plus a differing summary", () => {
    const done = agent({ status: "done", result: "## Findings\n\n- **Setup** is described", task: task({ status: "completed", summary: "The readme explains the setup" }) });
    render(<ChatActivity items={[done, { kind: "tool", id: "x", name: "Read", input: { file_path: "a.ts" }, status: "done", result: "body" }]} live={false} />);
    fireEvent.click(screen.getByTestId("chat-activity").querySelector(".chat-act-line") as HTMLElement);
    const step = screen.getAllByTestId("chat-step")[0] as HTMLElement;
    fireEvent.click(within(step).getByRole("button"));
    const body = within(step).getByTestId("chat-task-result");
    expect(body.querySelector("h2")).toHaveTextContent("Findings");
    expect(body.querySelector("strong")).toHaveTextContent("Setup");
    expect(body).toHaveTextContent("The readme explains the setup");
  });

  // @covers FR-01.86
  it("a failed agent is marked failed and no summary is repeated when it equals the result", () => {
    const failed = agent({ status: "error", result: "same", task: task({ status: "failed", summary: "same" }) });
    render(<ChatActivity items={[failed, agent({ id: "t2", status: "done", result: "r", task: task({ taskId: "k2", status: "completed" }) })]} live={false} />);
    fireEvent.click(screen.getByTestId("chat-activity").querySelector(".chat-act-line") as HTMLElement);
    const step = screen.getAllByTestId("chat-step")[0] as HTMLElement;
    expect(step).toHaveAttribute("data-status", "error");
    expect(within(step).getByText("failed")).toBeInTheDocument();
    fireEvent.click(within(step).getByRole("button"));
    expect(within(step).getAllByTestId("chat-text")).toHaveLength(1);
  });
});

describe("a stopped agent (C-6)", () => {
  // @covers FR-01.86
  it("shows 'stopped' and no success mark", () => {
    const stopped = agent({ status: "done", result: "partial", task: task({ status: "stopped" }) });
    render(<ChatActivity items={[stopped]} live={false} />);
    fireEvent.click(screen.getByTestId("chat-activity").querySelector(".chat-act-line") as HTMLElement);
    const step = screen.getByTestId("chat-step");
    expect(within(step).getByTestId("chat-task-stopped")).toHaveTextContent("stopped");
    expect(step.querySelector(".chat-step-mark svg")).toBeNull();
    expect(within(step).queryByText("failed")).toBeNull();
    expect(step).toHaveAttribute("data-status", "stopped"); // X-4
  });

  // @covers FR-01.86
  it("a step whose tool status is error but whose agent completed does not show failed (X-3)", () => {
    render(<ChatActivity items={[agent({ status: "error", result: "r", task: task({ status: "completed" }) })]} live={false} />);
    fireEvent.click(screen.getByTestId("chat-activity").querySelector(".chat-act-line") as HTMLElement);
    const step = screen.getByTestId("chat-step");
    expect(within(step).queryByText("failed")).toBeNull();
    expect(step).toHaveAttribute("data-status", "done");
  });
});

describe("ChatRunning (R-11)", () => {
  // @covers FR-01.86
  it("lists running agents from the items and shells from the background list, unique by task id, agent entries of the list left out", () => {
    const items: ChatItem[] = [agent(), agent({ id: "toolu_2", task: task({ taskId: "k2", status: "completed" }) }), agent({ id: "toolu_3", task: task({ taskId: "k1" }) })];
    const rows = runningEntries(items, [{ taskId: "b1", type: "shell", description: "Dev server" }, { taskId: "b1", type: "shell", description: "Dev server" }, { taskId: "k1", type: "agent", description: "dup" }, { taskId: "o1", type: "other", description: "" }]);
    expect(rows.map((r) => [r.kind, r.key])).toEqual([["agent", "k1"], ["shell", "b1"], ["shell", "o1"]]);
    render(<ChatRunning items={items} background={[{ taskId: "b1", type: "shell", description: "Dev server" }]} />);
    expect(within(screen.getByTestId("chat-running")).getByRole("status", { name: "Running now" })).toHaveTextContent("Check the readme");
    expect(screen.getByTestId("chat-running").querySelector("ul")).not.toHaveAttribute("role"); // a plain list: its items stay list items (C-3)
    expect(screen.getByTestId("chat-running-agent").closest("ul")).not.toBeNull();
    expect(screen.getByTestId("chat-running-agent")).toHaveTextContent("Check the readme");
    expect(screen.getByTestId("chat-running-shell")).toHaveTextContent("Dev server");
  });

  // @covers FR-01.86
  it("keeps the changing progress text out of the live region's announcement (C-3)", () => {
    render(<ChatRunning items={[agent({ task: task({ lastTool: "Read", toolUses: 3 }) })]} background={undefined} />);
    expect(screen.getByTestId("chat-running-progress")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("chat-running-progress")).toHaveTextContent("Read, 3 steps");
    expect(screen.getByTestId("chat-running-agent").querySelector(".chat-running-text")).toHaveTextContent(/^Check the readme$/);
  });

  // @covers FR-01.86
  it("is not in the DOM while nothing runs, and a shell leaves with the list", () => {
    const { rerender } = render(<ChatRunning items={[]} background={[{ taskId: "b1", type: "shell", description: "Dev server" }]} />);
    expect(screen.getByTestId("chat-running")).toBeInTheDocument();
    rerender(<ChatRunning items={[]} background={[]} />);
    expect(screen.queryByTestId("chat-running")).toBeNull();
    rerender(<ChatRunning items={[agent({ task: task({ status: "completed" }) })]} background={undefined} />);
    expect(screen.queryByTestId("chat-running")).toBeNull();
  });
});

describe("the working line (AC 11)", () => {
  const feed = (activity: string | null | undefined, running = true) =>
    render(<ChatFeed items={[{ kind: "user", id: "u", text: "hi", ts: 1 }]} running={running} ready active previews={previews} activity={activity} onAnswer={vi.fn()} onPlan={vi.fn()} />);

  // @covers FR-01.86
  it("shows the CLI's own text when no step is running, and a plain Working without one", () => {
    const { unmount } = feed("Writing test.txt");
    expect(screen.getByTestId("chat-status-step")).toHaveTextContent("Writing test.txt");
    unmount();
    feed(null);
    expect(screen.getByTestId("chat-status-step")).toHaveTextContent("Working");
  });
});
