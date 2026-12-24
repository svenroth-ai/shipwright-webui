/*
 * Selecting a running entry above the message field (FR-01.86): beside a panel the step shows there and the
 * conversation stays as it was; without a panel its group opens and the step shows in place.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatBackgroundTask } from "../../types/chatWire";
import { ChatSlotProvider } from "../external/chatSlot";
import { StepSelectionProvider, useStepPanel, useStepStore, type StepStore } from "../external/stepDetailSlot";
import { ChatActivity } from "./ChatActivity";
import { ChatRunning } from "./ChatRunning";
import type { ToolItem } from "./stepKind";

const shell: ToolItem = { kind: "tool", id: "sh", name: "Bash", input: { command: "npm run dev" }, status: "done", result: "started", task: { taskId: "bg1", type: "shell", description: "Dev server", status: "running" } };
const other: ToolItem = { kind: "tool", id: "s2", name: "Bash", input: { command: "npm test" }, status: "done", result: "green" };
const items = [other, shell];
const background: ChatBackgroundTask[] = [{ taskId: "bg1", type: "shell", description: "Dev server" } as ChatBackgroundTask];

let store!: StepStore;
function Probe() {
  store = useStepStore();
  return null;
}
function Beside({ available }: { available: boolean }) {
  const panel = useStepPanel("home", available);
  return panel.shown ? <div ref={panel.hostRef} data-testid="host" /> : null;
}
const pageWith = (available: boolean, running: ChatBackgroundTask[]): ReactNode => (
  <QueryClientProvider client={new QueryClient()}>
    <ChatSlotProvider scope="t1">
      <StepSelectionProvider scope="t1">
        <Probe />
        <ChatActivity items={items} live={false} />
        <ChatRunning items={items} background={running} />
        <Beside available={available} />
      </StepSelectionProvider>
    </ChatSlotProvider>
  </QueryClientProvider>
);
const page = (available: boolean): ReactNode => pageWith(available, background);
const line = () => screen.getByTestId("chat-activity").querySelector(".chat-act-line") as HTMLElement;
const entry = () => screen.getByTestId("chat-running-open");
const seenSteps = () => screen.queryAllByTestId("chat-step").filter((el) => el.closest("[hidden]") === null);

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

describe("selecting a running entry", () => {
  // @covers FR-01.86
  it("beside a panel shows the step there and leaves the activity line closed and the conversation unscrolled", () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    render(page(true));
    fireEvent.click(entry());
    expect(store.get().selected).toBe("sh");
    expect(screen.getByTestId("host").querySelector("[data-testid=chat-step-detail]")).not.toBeNull();
    expect(line()).toHaveAttribute("aria-expanded", "false");
    expect(seenSteps()).toHaveLength(0);
    expect(scroll).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("beside a panel gives the focus back to the entry when the step is closed, and the line stays closed", () => {
    render(page(true));
    entry().focus();
    fireEvent.click(entry());
    fireEvent.click(screen.getByTestId("chat-step-close"));
    expect(store.get().selected).toBeNull();
    expect(document.activeElement).toBe(entry());
    expect(line()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryAllByTestId("chat-step")).toHaveLength(0);
  });

  // @covers FR-01.86
  it("when the entry has ended before the step is closed, the focus goes to the conversation, not nowhere", () => {
    const view = render(<div data-testid="chat-feed" tabIndex={0}>{page(true)}</div>);
    fireEvent.click(entry());
    view.rerender(<div data-testid="chat-feed" tabIndex={0}>{pageWith(true, [])}</div>); // the shell ended: its entry is gone
    fireEvent.click(screen.getByTestId("chat-step-close"));
    expect(document.activeElement).toBe(screen.getByTestId("chat-feed"));
  });

  // @covers FR-01.86
  it("beside a panel the user can still open the line: the step stays selected and is marked", () => {
    render(page(true));
    fireEvent.click(entry());
    fireEvent.click(line());
    expect(store.get().selected).toBe("sh");
    expect(seenSteps()).toHaveLength(2);
    expect(seenSteps()[1]!.querySelector(".chat-step-btn")).toHaveAttribute("aria-current", "true");
    fireEvent.click(line()); // closing the line that holds the selection ends it
    expect(store.get().selected).toBeNull();
  });

  // @covers FR-01.86
  it("without a panel opens the group and shows the step in place", () => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    render(page(false));
    fireEvent.click(entry());
    expect(line()).toHaveAttribute("aria-expanded", "true");
    expect(seenSteps()).toHaveLength(2);
    expect(screen.getByTestId("chat-activity").querySelector("[data-testid=chat-step-detail]")).not.toBeNull();
    act(() => store.clear());
    expect(line()).toHaveAttribute("aria-expanded", "true"); // stays open so the step can take the focus back
  });
});
