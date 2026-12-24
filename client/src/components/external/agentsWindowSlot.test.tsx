/*
 * agentsWindowSlot: the page's registry of Agents windows, one per chat place (FR-01.86).
 */
import { act, render, renderHook } from "@testing-library/react";
import { useLayoutEffect, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { AgentsWindowProvider, useAgentsOpener, useRegisterAgentsWindow, type OpenAgents } from "./agentsWindowSlot";
import { ChatSlotProvider, useChatSlotPlace, type ChatPlace } from "./chatSlot";

const knows = (...known: string[]) => vi.fn<OpenAgents>(async (ids) => (ids.some((id) => known.includes(id)) ? "opened" : "unknown"));
const from = document.createElement("button");
const wanted = () => true;

function Host({ place, openAgents, enabled = true }: { place: ChatPlace; openAgents: OpenAgents; enabled?: boolean }) {
  useRegisterAgentsWindow(place, openAgents, enabled);
  return null;
}
/** Puts a box for the Mission chat place on the page, which makes "mission" the active place. */
function MissionPlace() {
  const ref = useChatSlotPlace("mission", true);
  return <div ref={ref} />;
}

let opener!: ReturnType<typeof useAgentsOpener>;
function Probe() {
  const open = useAgentsOpener();
  useLayoutEffect(() => { opener = open; });
  return null;
}
const page = (children: ReactNode) => (
  <ChatSlotProvider scope="t1">
    <AgentsWindowProvider><Probe />{children}</AgentsWindowProvider>
  </ChatSlotProvider>
);

describe("agents window slot", () => {
  // @covers FR-01.86
  it("opens through the host of the active place, trying each id until one is known", async () => {
    const home = knows("b");
    render(page(<Host place="home" openAgents={home} />));
    await expect(opener(["a", "b"], from, wanted)).resolves.toBe("opened");
    expect(home).toHaveBeenCalledWith(["a", "b"], from, wanted);
  });

  // @covers FR-01.86
  it("answers unknown when the host knows none of the ids", async () => {
    render(page(<Host place="home" openAgents={knows()} />));
    await expect(opener(["a", "b"], from, wanted)).resolves.toBe("unknown");
  });

  // @covers FR-01.86
  it("asks the host of the place the chat is shown at, not the other one", async () => {
    const home = knows("a");
    const mission = knows("a");
    render(page(<><Host place="home" openAgents={home} /><Host place="mission" openAgents={mission} /><MissionPlace /></>));
    await act(async () => { await expect(opener(["a"], from, wanted)).resolves.toBe("opened"); });
    expect(mission).toHaveBeenCalled();
    expect(home).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("forgets a host that unmounts or is no longer enabled", () => {
    const home = knows("a");
    const view = render(page(<Host place="home" openAgents={home} />));
    view.rerender(page(<Host place="home" openAgents={home} enabled={false} />));
    expect(opener(["a"], from, wanted)).toBeNull();
    view.rerender(page(<Host place="home" openAgents={home} />));
    expect(opener(["a"], from, wanted)).not.toBeNull();
    view.rerender(page(null));
    expect(opener(["a"], from, wanted)).toBeNull();
  });

  // @covers FR-01.86
  it("calls the latest opener of a registered host", async () => {
    const first = knows();
    const second = knows("a");
    const view = render(page(<Host place="home" openAgents={first} />));
    view.rerender(page(<Host place="home" openAgents={second} />));
    await expect(opener(["a"], from, wanted)).resolves.toBe("opened");
    expect(first).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("without a provider nothing opens, and registering is a no-op", () => {
    const home = knows("a");
    const view = renderHook(() => { useRegisterAgentsWindow("home", home, true); return useAgentsOpener(); });
    expect(view.result.current(["a"], from, wanted)).toBeNull();
    expect(home).not.toHaveBeenCalled();
  });
});
