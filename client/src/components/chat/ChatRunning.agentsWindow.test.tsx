/*
 * The running strip's agent entry opens the Agents window on that agent; an agent the window's list does not
 * hold yet is looked for in a fresh scan first, and its step is selected only when that scan does not know it
 * either (FR-01.86). A shell entry selects its step as before. Real controller, stubbed session-info route.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatBackgroundTask } from "../../types/chatWire";
import { useMissionAgents, type MissionAgents } from "../../hooks/useMissionAgents";
import { AgentsWindowProvider, useRegisterAgentsWindow } from "../external/agentsWindowSlot";
import { StepSelectionProvider, useStepStore, type StepStore } from "../external/stepDetailSlot";
import { ChatRunning } from "./ChatRunning";
import type { ToolItem } from "./stepKind";

const fetchInfo = vi.hoisted(() => vi.fn());
vi.mock("../../lib/sessionInfoApi", () => ({ fetchSessionInfo: fetchInfo }));

const agent: ToolItem = { kind: "tool", id: "toolu_a", name: "Agent", input: {}, status: "running", task: { taskId: "agent1", type: "agent", description: "Check the readme", status: "running" } };
const shell: ToolItem = { kind: "tool", id: "toolu_s", name: "Bash", input: { command: "npm run dev" }, status: "done", task: { taskId: "bg1", type: "shell", description: "Dev server", status: "running" } };
const background: ChatBackgroundTask[] = [{ taskId: "bg1", type: "shell", description: "Dev server" }];

const list = (...agents: { agentId: string; toolUseId?: string }[]) => ({ status: "ok", info: { subagents: agents.map((a) => ({ toolUseId: null, state: "running", ...a })) } });

let store!: StepStore;
let window_!: MissionAgents;
function Probe() {
  store = useStepStore();
  return null;
}
function Host({ shown }: { shown: boolean }) {
  window_ = useMissionAgents(shown ? "t1" : null, "active"); // as both real hosts do
  useRegisterAgentsWindow("home", window_.openForFresh, shown);
  return null;
}
const page = (items: ToolItem[], shown = true) => (
  <QueryClientProvider client={client}>
    <AgentsWindowProvider>
      <StepSelectionProvider scope="t1">
        <Probe />
        <Host shown={shown} />
        <ChatRunning items={items} background={items.length === 0 ? [] : background} />
      </StepSelectionProvider>
    </AgentsWindowProvider>
  </QueryClientProvider>
);
let client: QueryClient;

/** Renders with the list as it was when the host read it; `then` answers every later scan. */
async function setup(first: unknown, then: () => Promise<unknown> = async () => first) {
  fetchInfo.mockResolvedValueOnce(first).mockImplementation(then);
  const view = render(page([agent, shell]));
  await waitFor(() => expect(client.getQueryData(["session-info", "t1"])).toBeDefined());
  const entry = (kind: "agent" | "shell") => within(screen.getByTestId(`chat-running-${kind}`)).getByTestId("chat-running-open");
  const click = async (kind: "agent" | "shell") => { await act(async () => { fireEvent.click(entry(kind)); }); };
  return { view, entry, click };
}
const scans = () => fetchInfo.mock.calls.length - 1;

beforeEach(() => {
  fetchInfo.mockReset();
  client = new QueryClient();
});

describe("running strip and the Agents window", () => {
  // @covers FR-01.86
  it("opens the window for a known agent and selects no step", async () => {
    const { entry, click } = await setup(list({ agentId: "agent1" }));
    await click("agent");
    await waitFor(() => expect(window_.open).toBe(true));
    expect(window_.selectedId).toBe("agent1");
    expect(window_.returnFocusRef.current).toBe(entry("agent"));
    expect(store.get().selected).toBeNull();
  });

  // @covers FR-01.86
  it("finds the agent by the id of its tool item when the task id is not known", async () => {
    const { click } = await setup(list({ agentId: "other", toolUseId: "toolu_a" }));
    await click("agent");
    await waitFor(() => expect(window_.selectedId).toBe("other"));
    expect(store.get().selected).toBeNull();
  });

  // @covers FR-01.86
  it("scans again for an agent the list does not hold yet and opens the window on it", async () => {
    const { entry, click } = await setup(list(), async () => list({ agentId: "agent1" }));
    await click("agent");
    await waitFor(() => expect(window_.open).toBe(true));
    expect(window_.selectedId).toBe("agent1");
    expect(window_.returnFocusRef.current).toBe(entry("agent"));
    expect(store.get().selected).toBeNull();
    expect(scans()).toBe(1); // opening on a fresh list asks for no second one
  });

  // @covers FR-01.86
  it("selects the agent's step when the window does not know the agent yet", async () => {
    const { click } = await setup(list());
    await click("agent");
    await waitFor(() => expect(store.get().selected).toBe("toolu_a"));
    expect(window_.open).toBe(false);
    expect(scans()).toBe(1);
  });

  // @covers FR-01.86
  it("selects the agent's step when the fresh scan fails", async () => {
    const { click } = await setup(list(), async () => { throw new Error("no route"); });
    await click("agent");
    await waitFor(() => expect(store.get().selected).toBe("toolu_a"));
    expect(window_.open).toBe(false);
  });

  // @covers FR-01.86
  it("scans once for a second click while the first is pending", async () => {
    let answer!: (v: unknown) => void;
    const { click } = await setup(list(), () => new Promise((r) => { answer = r; }));
    await click("agent");
    await click("agent");
    expect(scans()).toBe(1);
    await act(async () => { answer(list({ agentId: "agent1" })); });
    await waitFor(() => expect(window_.open).toBe(true));
  });

  // @covers FR-01.86
  it("does nothing when the entry is gone before the scan answers", async () => {
    let answer!: (v: unknown) => void;
    const { view, click } = await setup(list(), () => new Promise((r) => { answer = r; }));
    await click("agent");
    view.rerender(page([]));
    await act(async () => { answer(list({ agentId: "agent1" })); });
    expect(window_.open).toBe(false);
    expect(store.get().selected).toBeNull();
  });

  // @covers FR-01.86
  it("leaves a later choice alone: a shell picked while the scan runs stays selected", async () => {
    let answer!: (v: unknown) => void;
    const { click } = await setup(list(), () => new Promise((r) => { answer = r; }));
    await click("agent");
    await click("shell");
    await act(async () => { answer(list({ agentId: "agent1" })); });
    expect(store.get().selected).toBe("toolu_s");
    expect(window_.open).toBe(false);
  });

  // @covers FR-01.86
  it("does nothing when the window's place is left while the scan runs", async () => {
    let answer!: (v: unknown) => void;
    const { view, click } = await setup(list(), () => new Promise((r) => { answer = r; }));
    await click("agent");
    view.rerender(page([agent, shell], false));
    await act(async () => { answer(list({ agentId: "agent1" })); });
    view.rerender(page([agent, shell]));
    expect(window_.open).toBe(false);
    expect(store.get().selected).toBeNull();
  });

  // @covers FR-01.86
  it("leaves a step picked in the conversation alone while the scan runs", async () => {
    let answer!: (v: unknown) => void;
    const { click } = await setup(list(), () => new Promise((r) => { answer = r; }));
    await click("agent");
    act(() => store.select("toolu_line")); // a step line of the feed
    await act(async () => { answer(list({ agentId: "agent1" })); });
    expect(window_.open).toBe(false);
    expect(store.get().selected).toBe("toolu_line");
  });

  // @covers FR-01.86
  it("marks the entry busy only while its scan runs", async () => {
    let answer!: (v: unknown) => void;
    const { entry, click } = await setup(list(), () => new Promise((r) => { answer = r; }));
    expect(entry("agent")).not.toHaveAttribute("aria-busy");
    await click("agent");
    expect(entry("agent")).toHaveAttribute("aria-busy", "true");
    expect(entry("shell")).not.toHaveAttribute("aria-busy");
    await act(async () => { answer(list()); });
    await waitFor(() => expect(entry("agent")).not.toHaveAttribute("aria-busy"));
  });

  // @covers FR-01.86
  it("selects the step of a shell without asking the window", async () => {
    const { click } = await setup(list({ agentId: "bg1" }));
    await click("shell");
    expect(window_.open).toBe(false);
    expect(store.get().selected).toBe("toolu_s");
    expect(scans()).toBe(0);
  });
});
