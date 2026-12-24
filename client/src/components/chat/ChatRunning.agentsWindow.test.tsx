/*
 * The running strip's agent entry opens the Agents window on that agent; the step is selected only when
 * the window does not know the agent (FR-01.86). A shell entry selects its step as before.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatBackgroundTask } from "../../types/chatWire";
import { AgentsWindowProvider, useRegisterAgentsWindow } from "../external/agentsWindowSlot";
import { StepSelectionProvider, useStepStore, type StepStore } from "../external/stepDetailSlot";
import { ChatRunning } from "./ChatRunning";
import type { ToolItem } from "./stepKind";

const agent: ToolItem = { kind: "tool", id: "toolu_a", name: "Agent", input: {}, status: "running", task: { taskId: "agent1", type: "agent", description: "Check the readme", status: "running" } };
const shell: ToolItem = { kind: "tool", id: "toolu_s", name: "Bash", input: { command: "npm run dev" }, status: "done", task: { taskId: "bg1", type: "shell", description: "Dev server", status: "running" } };
const background: ChatBackgroundTask[] = [{ taskId: "bg1", type: "shell", description: "Dev server" }];

let store!: StepStore;
function Probe() {
  store = useStepStore();
  return null;
}
function Host({ openFor }: { openFor: (id?: string) => boolean }) {
  useRegisterAgentsWindow("home", openFor, true);
  return null;
}
function setup(known: string[]) {
  const openFor = vi.fn((id?: string) => known.includes(id ?? ""));
  render(
    <AgentsWindowProvider>
      <StepSelectionProvider scope="t1">
        <Probe />
        <Host openFor={openFor} />
        <ChatRunning items={[agent, shell]} background={background} />
      </StepSelectionProvider>
    </AgentsWindowProvider>,
  );
  const click = (kind: "agent" | "shell") => fireEvent.click(within(screen.getByTestId(`chat-running-${kind}`)).getByTestId("chat-running-open"));
  return { openFor, click };
}

describe("running strip and the Agents window", () => {
  // @covers FR-01.86
  it("opens the window for a known agent and selects no step", () => {
    const { openFor, click } = setup(["agent1"]);
    click("agent");
    expect(openFor.mock.calls.map((c) => c[0])).toEqual(["agent1"]);
    expect(store.get().selected).toBeNull();
  });

  // @covers FR-01.86
  it("finds the agent by the id of its tool item when the task id is not known", () => {
    const { openFor, click } = setup(["toolu_a"]);
    click("agent");
    expect(openFor.mock.calls.map((c) => c[0])).toEqual(["agent1", "toolu_a"]);
    expect(store.get().selected).toBeNull();
  });

  // @covers FR-01.86
  it("selects the agent's step when the window does not know the agent yet", () => {
    const { click } = setup([]);
    click("agent");
    expect(store.get().selected).toBe("toolu_a");
  });

  // @covers FR-01.86
  it("selects the step of a shell without asking the window", () => {
    const { openFor, click } = setup(["bg1", "toolu_s"]);
    click("shell");
    expect(openFor).not.toHaveBeenCalled();
    expect(store.get().selected).toBe("toolu_s");
  });
});
