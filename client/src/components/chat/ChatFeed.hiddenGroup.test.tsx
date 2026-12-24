/*
 * The running group that the status line stands for (FR-01.86): a step selected from the running strip, with the
 * detail in the panel, leaves it out of the conversation; a step the reader selected in the group keeps it there.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { ChatSlotProvider } from "../external/chatSlot";
import { StepSelectionProvider, useStepPanel, useStepStore, type StepStore } from "../external/stepDetailSlot";
import { ChatFeed } from "./ChatFeed";
import type { ImagePreviews } from "./chatImages";

const items: ChatItem[] = [
  { kind: "user", id: "u1", text: "go", ts: 0 } as ChatItem,
  { kind: "tool", id: "s1", name: "Bash", input: { command: "npm test" }, status: "done", result: "green" } as ChatItem,
  { kind: "tool", id: "s2", name: "Bash", input: { command: "npm run build" }, status: "running" } as ChatItem,
];
const previews = { urlFor: () => null } as unknown as ImagePreviews;
let store!: StepStore;
function Probe() {
  store = useStepStore();
  return null;
}
function Beside() {
  const panel = useStepPanel("home", true);
  return panel.shown ? <div ref={panel.hostRef} data-testid="host" /> : null;
}
const page = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <ChatSlotProvider scope="t1">
      <StepSelectionProvider scope="t1">
        <Probe />
        <ChatFeed items={items} running ready active previews={previews} onAnswer={() => undefined} onPlan={() => undefined} />
        <Beside />
      </StepSelectionProvider>
    </ChatSlotProvider>
  </QueryClientProvider>,
);
const group = () => screen.queryByTestId("chat-activity");

describe("the running group and a selected step", () => {
  // @covers FR-01.86
  it("stays out of the conversation for a step selected from the strip, and still shows its detail in the panel", () => {
    page();
    expect(group()).toBeNull(); // the status line stands for it
    act(() => store.select("s1", true, document.body));
    expect(group()!.closest("[hidden]")).not.toBeNull();
    expect(screen.getByTestId("host").querySelector("[data-testid=chat-step-detail]")).not.toBeNull();
  });

  // @covers FR-01.86
  it("stays in the conversation for a step the reader selected on its line", () => {
    page();
    act(() => store.select("s1"));
    expect(group()!.closest("[hidden]")).toBeNull();
    expect(screen.getByTestId("host").querySelector("[data-testid=chat-step-detail]")).not.toBeNull();
  });
});
