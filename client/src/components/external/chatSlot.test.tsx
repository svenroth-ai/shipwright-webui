/*
 * chatSlot registry (FR-01.86, R-1 to R-5): one container, two places, home as the fallback.
 */
import { describe, it, expect } from "vitest";
import { StrictMode, useState } from "react";
import { createPortal } from "react-dom";
import { act, render } from "@testing-library/react";

import { ChatSlotProvider, activePlace, useActiveChatPlace, useChatSlotContainer, useChatSlotPlace, type ChatPlace } from "./chatSlot";

function Place({ place, shown, testId }: { place: ChatPlace; shown: boolean; testId: string }) {
  const ref = useChatSlotPlace(place, shown);
  return <div ref={ref} data-testid={testId} />;
}
function Chat() {
  const container = useChatSlotContainer(true);
  const place = useActiveChatPlace();
  return container ? createPortal(<input data-testid="field" data-place={place} />, container) : null;
}
function Harness({ home = true, mission = true, shown = true, scope = "t1" }: { home?: boolean; mission?: boolean; shown?: boolean; scope?: string }) {
  return (
    <ChatSlotProvider scope={scope}>
      {home && <Place place="home" shown testId="home" />}
      {mission && <Place place="mission" shown={shown} testId="mission" />}
      <Chat />
    </ChatSlotProvider>
  );
}
const slots = (root: ParentNode) => root.querySelectorAll("[data-chat-slot]");

describe("activePlace", () => {
  // @covers FR-01.86
  it("is mission only when registered and shown, else home", () => {
    expect(activePlace({})).toBe("home");
    expect(activePlace({ mission: null })).toBe("home");
    expect(activePlace({ mission: { shown: false } })).toBe("home");
    expect(activePlace({ mission: { shown: true } })).toBe("mission");
  });
});

describe("chat slot registry", () => {
  // @covers FR-01.86
  it("keeps one container, in the mission place while shown, home otherwise", () => {
    const view = render(<Harness shown />);
    const field = view.getByTestId("field");
    expect(view.getByTestId("mission").contains(field)).toBe(true);
    expect(slots(document.body)).toHaveLength(1);
    view.rerender(<Harness shown={false} />);
    expect(view.getByTestId("home").contains(view.getByTestId("field"))).toBe(true);
    expect(view.getByTestId("field")).toBe(field); // the same element, moved - not recreated
    expect(view.getByTestId("field")).toHaveAttribute("data-place", "home");
    view.rerender(<Harness shown />);
    expect(view.getByTestId("mission").contains(view.getByTestId("field"))).toBe(true);
    expect(view.getByTestId("field")).toBe(field);
    expect(view.getByTestId("field")).toHaveAttribute("data-place", "mission");
  });

  // @covers FR-01.86
  it("place boxes stay free of React children", () => {
    const view = render(<Harness />);
    expect(view.getByTestId("home").childElementCount + view.getByTestId("mission").childElementCount).toBe(1); // only the container, in one of them
  });

  // @covers FR-01.86
  it("a StrictMode double mount still has one container and one field", () => {
    const view = render(<StrictMode><Harness /></StrictMode>);
    expect(slots(document.body)).toHaveLength(1);
    expect(view.getAllByTestId("field")).toHaveLength(1);
    expect(view.getByTestId("mission").contains(view.getByTestId("field"))).toBe(true);
  });

  // @covers FR-01.86
  it("is back in the home place, still connected, after the mission place unmounted", () => {
    const view = render(<Harness />);
    const field = view.getByTestId("field");
    view.rerender(<Harness mission={false} />);
    expect(view.getByTestId("home").contains(field)).toBe(true);
    expect(field.isConnected).toBe(true);
  });

  // @covers FR-01.86
  it("recovers when the container was cut out with a removed box and no cleanup move ran", () => {
    const view = render(<Harness shown />);
    const container = slots(document.body)[0] as HTMLElement;
    container.remove(); // what a box removed without our cleanup would leave behind: a detached container
    expect(() => view.rerender(<Harness shown={false} />)).not.toThrow();
    expect(view.getByTestId("home").contains(container)).toBe(true);
    expect(() => view.rerender(<Harness shown />)).not.toThrow();
    expect(view.getByTestId("mission").contains(container)).toBe(true);
    expect(view.getByTestId("field").isConnected).toBe(true);
  });

  // @covers FR-01.86
  it("a task change gets a new container", () => {
    const view = render(<Harness scope="a" />);
    const first = slots(document.body)[0];
    view.rerender(<Harness scope="b" />);
    const now = slots(document.body);
    expect(now).toHaveLength(1);
    expect(now[0]).not.toBe(first);
  });

  // @covers FR-01.86
  it("removes the container when the page unmounts", () => {
    const view = render(<Harness />);
    view.unmount();
    expect(slots(document.body)).toHaveLength(0);
  });

  // @covers FR-01.86
  it("is a no-op without a provider", () => {
    function Bare() {
      const ref = useChatSlotPlace("mission", true);
      const container = useChatSlotContainer(true);
      return <div ref={ref} data-testid="bare" data-container={String(container)} data-place={useActiveChatPlace()} />;
    }
    const view = render(<Bare />);
    expect(view.getByTestId("bare")).toHaveAttribute("data-container", "null");
    expect(view.getByTestId("bare")).toHaveAttribute("data-place", "home");
    expect(view.getByTestId("bare").childElementCount).toBe(0);
  });

  // @covers FR-01.86
  it("keeps the focus and the caret of the field through a move", () => {
    const view = render(<Harness shown={false} />);
    const field = view.getByTestId("field") as HTMLInputElement;
    field.value = "hello world";
    field.focus();
    field.setSelectionRange(2, 5, "backward");
    view.rerender(<Harness shown />);
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd, field.selectionDirection]).toEqual([2, 5, "backward"]);
  });

  // @covers FR-01.86
  it("does not take the focus when the field had none", () => {
    const view = render(<Harness shown={false} />);
    view.rerender(<Harness shown />);
    expect(document.activeElement).toBe(document.body);
  });

  // @covers FR-01.86
  it("uses moveBefore where the browser has it", () => {
    const calls: string[] = [];
    const proto = HTMLElement.prototype as unknown as { moveBefore?: (n: Node, c: Node | null) => void };
    proto.moveBefore = function (this: HTMLElement, n: Node, c: Node | null) { calls.push("moveBefore"); this.insertBefore(n, c); };
    try {
      const view = render(<Harness shown={false} />);
      view.rerender(<Harness shown />);
      expect(calls).toContain("moveBefore");
    } finally {
      delete proto.moveBefore;
    }
  });

  // @covers FR-01.86
  it("a state update inside the portal does not move the container", () => {
    function Counter() {
      const container = useChatSlotContainer(true);
      const [n, setN] = useState(0);
      return container ? createPortal(<button data-testid="inc" onClick={() => setN(n + 1)}>{n}</button>, container) : null;
    }
    const view = render(<ChatSlotProvider scope="x"><Place place="home" shown testId="home" /><Counter /></ChatSlotProvider>);
    act(() => view.getByTestId("inc").click());
    expect(view.getByTestId("inc")).toHaveTextContent("1");
    expect(slots(document.body)).toHaveLength(1);
  });

  // @covers FR-01.86
  it("the container is not created while nobody wants it (terminal view)", () => {
    let seen: HTMLElement | null | undefined;
    function Idle() {
      seen = useChatSlotContainer(false);
      return null;
    }
    render(<ChatSlotProvider scope="idle"><Place place="home" shown testId="home" /><Idle /></ChatSlotProvider>);
    expect(seen).toBeNull();
    expect(slots(document.body)).toHaveLength(0);
  });
});
