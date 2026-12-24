/*
 * agentsWindowSlot: the page's registry of Agents windows, one per chat place (FR-01.86).
 */
import { act, render, renderHook } from "@testing-library/react";
import { useLayoutEffect, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { AgentsWindowProvider, useAgentsOpener, useRegisterAgentsWindow } from "./agentsWindowSlot";
import { ChatSlotProvider, useChatSlotPlace, type ChatPlace } from "./chatSlot";

type Open = (id?: string) => boolean;
const knows = (...known: string[]) => vi.fn<Open>((id) => known.includes(id ?? ""));

function Host({ place, openFor, enabled = true }: { place: ChatPlace; openFor: Open; enabled?: boolean }) {
  useRegisterAgentsWindow(place, openFor, enabled);
  return null;
}
/** Puts a box for the Mission chat place on the page, which makes "mission" the active place. */
function MissionPlace() {
  const ref = useChatSlotPlace("mission", true);
  return <div ref={ref} />;
}

let opener!: (ids: string[]) => boolean;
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
  it("opens through the host of the active place, trying each id until one is known", () => {
    const home = knows("b");
    render(page(<Host place="home" openFor={home} />));
    expect(opener(["a", "b", "c"])).toBe(true);
    expect(home.mock.calls.map((c) => c[0])).toEqual(["a", "b"]);
  });

  // @covers FR-01.86
  it("returns false when the host knows none of the ids", () => {
    render(page(<Host place="home" openFor={knows()} />));
    expect(opener(["a", "b"])).toBe(false);
  });

  // @covers FR-01.86
  it("asks the host of the place the chat is shown at, not the other one", () => {
    const home = knows("a");
    const mission = knows("a");
    render(page(<><Host place="home" openFor={home} /><Host place="mission" openFor={mission} /><MissionPlace /></>));
    act(() => { expect(opener(["a"])).toBe(true); });
    expect(mission).toHaveBeenCalledWith("a");
    expect(home).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("forgets a host that unmounts or is no longer enabled", () => {
    const home = knows("a");
    const view = render(page(<Host place="home" openFor={home} />));
    view.rerender(page(<Host place="home" openFor={home} enabled={false} />));
    expect(opener(["a"])).toBe(false);
    view.rerender(page(<Host place="home" openFor={home} />));
    expect(opener(["a"])).toBe(true);
    view.rerender(page(null));
    expect(opener(["a"])).toBe(false);
  });

  // @covers FR-01.86
  it("calls the latest openFor of a registered host", () => {
    const first = knows();
    const second = knows("a");
    const view = render(page(<Host place="home" openFor={first} />));
    view.rerender(page(<Host place="home" openFor={second} />));
    expect(opener(["a"])).toBe(true);
    expect(first).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("without a provider nothing opens, and registering is a no-op", () => {
    const home = knows("a");
    const view = renderHook(() => { useRegisterAgentsWindow("home", home, true); return useAgentsOpener(); });
    expect(view.result.current(["a"])).toBe(false);
    expect(home).not.toHaveBeenCalled();
  });
});
