/*
 * The selected step: its detail in place or in the panel's host, the selection, and the running strip (FR-01.86).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CHAT_STUB_RESULT, type ChatItem, type ChatTask } from "../../types/chatWire";
import { StepSelectionProvider, useStepPanel, useStepStore, type StepStore } from "../external/stepDetailSlot";
import { recentSteps } from "./AgentStepBody";
import { ChatActivity } from "./ChatActivity";
import { ChatRunning, runningEntries } from "./ChatRunning";
import { inputText, stepNotes } from "./StepDetail";
import { isAgentStep, stepState, type ToolItem } from "./stepKind";
import { useForgetLostSelection } from "./useForgetLostSelection";

const tool = (over: Partial<ToolItem> = {}): ToolItem => ({ kind: "tool", id: "s1", name: "Bash", input: { command: "npm test" }, status: "done", result: "all green", ...over });
const task = (over: Partial<ChatTask> = {}): ChatTask => ({ taskId: "ag1", type: "agent", description: "Check the readme", status: "running", ...over });
const agent = (over: Partial<ToolItem> = {}): ToolItem => tool({ id: "a1", name: "Agent", input: { prompt: "Read the readme", subagent_type: "explore" }, status: "running", result: undefined, task: task({ toolUses: 2, lastTool: "Read" }), ...over });

let store!: StepStore;
function Probe() {
  store = useStepStore();
  return null;
}
const inPage = (ui: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>
    <StepSelectionProvider scope="t1"><Probe />{ui}</StepSelectionProvider>
  </QueryClientProvider>
);
const openLine = () => fireEvent.click(screen.getByTestId("chat-activity").querySelector(".chat-act-line") as HTMLElement);
const stepButton = (n = 0) => screen.getAllByTestId("chat-step")[n]!.querySelector(".chat-step-btn") as HTMLElement;
afterEach(() => vi.unstubAllGlobals());

describe("step facts", () => {
  // @covers FR-01.86
  it("knows an agent by its task, or by the agent tool with a prompt", () => {
    expect(isAgentStep(agent())).toBe(true);
    expect(isAgentStep(tool({ name: "Task", input: { prompt: "p" } }))).toBe(true);
    expect(isAgentStep(tool({ name: "Agent", input: {} }))).toBe(false);
    expect(isAgentStep(tool({ task: task({ type: "shell" }) }))).toBe(false);
    expect(stepState(agent({ status: "error", task: task({ status: "completed" }) }))).toBe("done");
    expect(stepState(tool({ status: "error" }))).toBe("failed");
  });

  // @covers FR-01.86
  it("shows the command or path in full first, then every other input", () => {
    const long = `echo ${"x".repeat(200)}`;
    expect(inputText(tool({ input: { command: long } }))).toBe(long);
    expect(inputText(tool({ name: "Edit", input: { file_path: "/a/b.ts", old_string: "a", replace_all: true } }))).toBe("/a/b.ts\n\nold_string: a\nreplace_all: true");
    expect(inputText(tool({ name: "mcp__x", input: { a: 1 } }))).toBe('{\n  "a": 1\n}');
    expect(inputText(tool({ input: {} }))).toBe("");
  });

  // @covers FR-01.86
  it("says what is missing or cut", () => {
    expect(stepNotes(tool({ inputDropped: true, truncated: true }))).toEqual(["The input was too large to keep.", "The result was cut at the size limit."]);
    expect(stepNotes(tool({ resultMissing: true, result: undefined }))).toEqual(["The result is not part of this section."]);
    expect(stepNotes(tool({ status: "running", result: undefined }))).toEqual(["Still running."]);
    expect(stepNotes(tool({ result: CHAT_STUB_RESULT, truncated: true }))).toEqual(["The result was released from memory to save space."]);
    expect(stepNotes(agent({ status: "done", result: "ok", truncated: true, task: task({ status: "completed", summary: CHAT_STUB_RESULT }) }))).toEqual(["The result was released from memory to save space."]);
  });

  // @covers FR-01.86
  it("reads the recent steps of an agent from its transcript and skips what does not parse", () => {
    const line = (name: string, input: object) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
    expect(recentSteps(["{half", line("Read", { file_path: "/x/readme.md" }), '{"type":"user"}', line("Bash", { command: "ls" })].join("\n"))).toEqual(["Read readme.md", "Ran ls"]);
  });
});

describe("the detail in place", () => {
  // @covers FR-01.86
  it("opens under the line with state, input, result and a copy control, marks the step, and closes back to it", () => {
    render(inPage(<ChatActivity items={[tool(), tool({ id: "s2" })]} live={false} />));
    openLine();
    fireEvent.click(stepButton());
    const detail = screen.getByTestId("chat-step-detail");
    expect(screen.getAllByTestId("chat-step")[0]).toContainElement(detail);
    expect(within(detail).getByTestId("chat-step-state")).toHaveTextContent("Done");
    expect(within(detail).getByTestId("chat-step-input")).toHaveTextContent("npm test");
    expect(within(detail).getByTestId("chat-step-output")).toHaveTextContent("all green");
    expect(within(detail).getByRole("button", { name: "Copy code" })).toBeInTheDocument();
    expect(stepButton()).toHaveAttribute("aria-current", "true");
    fireEvent.click(within(detail).getByTestId("chat-step-close"));
    expect(screen.queryByTestId("chat-step-detail")).toBeNull();
    expect(stepButton()).toHaveFocus();
  });

  // @covers FR-01.86
  it("keeps the group of the selected step open, and closing the group ends the selection", () => {
    render(inPage(<ChatActivity items={[tool(), tool({ id: "s2" })]} live={false} />));
    act(() => store.select("s2", true));
    expect(screen.getByTestId("chat-step-detail")).toBeInTheDocument();
    openLine();
    expect(store.get().selected).toBeNull();
    expect(screen.queryByTestId("chat-step")).toBeNull();
  });

  // @covers FR-01.86
  it("shows an agent's task, kind, activity and count, and the result when it arrives while selected", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "ok", content: JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "r.md" } }] } }), truncated: false, sizeBytes: 1 }), { status: 200, headers: { "content-type": "application/json" } })));
    const view = render(inPage(<ChatActivity items={[agent()]} live />));
    act(() => store.select("a1"));
    expect(screen.getByTestId("chat-agent-task")).toHaveTextContent("Read the readme");
    expect(screen.getByTestId("chat-agent-kind")).toHaveTextContent("explore · 2 steps · now: Read");
    await waitFor(() => expect(screen.getByTestId("chat-agent-recent")).toHaveTextContent("Read r.md"));
    view.rerender(inPage(<ChatActivity items={[agent({ status: "done", result: "**Done**", task: task({ status: "completed", toolUses: 2 }) })]} live={false} />));
    expect(screen.getByTestId("chat-step-state")).toHaveTextContent("Done");
  });
});

/** The panel as the sidebar drives it, with its own open and segment state. */
function Panel({ available, start, log }: { available: boolean; start: { open: boolean; segment: string }; log: (v: string) => void }) {
  const panel = useStepPanel("home", available);
  const drawn = `${start.open || panel.shown}:${panel.shown ? "viewer" : start.segment}`;
  const seen = useRef(`${start.open}:${start.segment}`);
  if (seen.current !== drawn) log((seen.current = drawn));
  return panel.shown ? <div ref={panel.hostRef} data-testid="host" /> : null;
}

describe("the detail beside the chat", () => {
  // @covers FR-01.86
  it("goes into the panel's host, opens the panel on the Viewer and puts it back afterwards", async () => {
    const log: string[] = [];
    render(inPage(<><ChatActivity items={[tool(), tool({ id: "s2" })]} live={false} /><Panel available start={{ open: false, segment: "info" }} log={(v) => log.push(v)} /></>));
    openLine();
    fireEvent.click(stepButton());
    await waitFor(() => expect(screen.getByTestId("host")).toContainElement(screen.getByTestId("chat-step-detail")));
    expect(screen.getByTestId("chat-activity")).not.toContainElement(screen.getByTestId("chat-step-detail"));
    expect(screen.getByTestId("host").firstElementChild).toHaveAttribute("data-chat-appearance");
    expect(log).toEqual(["true:viewer"]);
    fireEvent.click(screen.getByTestId("chat-step-close"));
    expect(log).toEqual(["true:viewer", "false:info"]);
    expect(stepButton()).toHaveFocus();
  });

  // @covers FR-01.86
  it("without room beside the chat the detail stays in place and the panel is left alone", () => {
    const log: string[] = [];
    render(inPage(<><ChatActivity items={[tool(), tool({ id: "s2" })]} live={false} /><Panel available={false} start={{ open: false, segment: "info" }} log={(v) => log.push(v)} /></>));
    openLine();
    fireEvent.click(stepButton());
    expect(screen.getByTestId("chat-activity")).toContainElement(screen.getByTestId("chat-step-detail"));
    expect(log).toEqual([]);
  });
});

describe("the running strip", () => {
  const shell = tool({ id: "bg", task: task({ taskId: "sh1", type: "shell" }) });
  const background = [{ taskId: "sh1", type: "shell" as const, description: "Dev server" }, { taskId: "sh2", type: "shell" as const, description: "Unknown start" }];

  // @covers FR-01.86
  it("makes a control of each entry whose step the chat knows, outside the live region", () => {
    expect(runningEntries([agent(), shell], background).map((e) => e.itemId)).toEqual(["a1", "bg", undefined]);
    render(inPage(<ChatRunning items={[agent(), shell]} background={background} />));
    const buttons = screen.getAllByTestId("chat-running-open");
    expect(buttons).toHaveLength(2);
    expect(screen.getByRole("status")).not.toContainElement(buttons[0]!);
    fireEvent.click(buttons[1]!);
    expect(store.get()).toMatchObject({ selected: "bg", reveal: { id: "bg", nonce: 1 } });
  });
});

describe("a selection the chat no longer holds", () => {
  // @covers FR-01.86
  it("ends after a snapshot without it, and stays while an older section holds it", () => {
    function Keeper({ items, pages }: { items: ChatItem[]; pages: ChatItem[][] }) {
      useForgetLostSelection(true, items, pages);
      return null;
    }
    const view = render(inPage(<Keeper items={[tool()]} pages={[]} />));
    act(() => store.select("s1"));
    view.rerender(inPage(<Keeper items={[]} pages={[[tool()]]} />));
    expect(store.get().selected).toBe("s1");
    view.rerender(inPage(<Keeper items={[]} pages={[]} />));
    expect(store.get().selected).toBeNull();
  });
});
