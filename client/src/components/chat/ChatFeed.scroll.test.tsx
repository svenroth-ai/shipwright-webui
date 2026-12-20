/*
 * ChatFeed reading position (FR-01.86, unit 3c, R-6): recorded while active, restored when the place changes
 * or the feed is active again. jsdom has no layout, so the scroller's geometry is stubbed.
 */
import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";

const auto = vi.hoisted(() => ({ atBottom: true }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: auto.atBottom, scrollToBottom: vi.fn() }) }));

import { ChatFeed } from "./ChatFeed";

const ROW = 100;
const items: ChatItem[] = Array.from({ length: 10 }, (_, i) => ({ kind: "user", id: `m${i}`, text: `message ${i}`, ts: 0 }));
const previews = { urlFor: () => null } as never;
const noop = () => undefined;

function feed(active: boolean, place: string, livePlace?: () => string) {
  return <ChatFeed items={items} running={false} ready active={active} place={place} livePlace={livePlace} previews={previews} onAnswer={noop} onPlan={noop} />;
}

/** Stubs the geometry of a 300px viewport over ten 100px rows; `state.top` is the scroll offset, `state.height` 0 while hidden. */
function stub(scroller: HTMLElement, state: { top: number; height: number }) {
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => state.height });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, get: () => ROW * items.length });
  Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => state.top, set: (v: number) => { state.top = Math.max(0, Math.min(v, ROW * items.length - 300)); } });
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: state.height, left: 0, right: 0, width: 0, height: state.height, x: 0, y: 0, toJSON: () => ({}) });
  scroller.querySelectorAll<HTMLElement>("[data-row-key]").forEach((row, i) => {
    row.getBoundingClientRect = () => ({ top: i * ROW - state.top, bottom: (i + 1) * ROW - state.top, left: 0, right: 0, width: 0, height: ROW, x: 0, y: 0, toJSON: () => ({}) });
  });
}

describe("ChatFeed reading position", () => {
  afterEach(() => { auto.atBottom = true; });

  // @covers FR-01.86
  it("still records a scroll after the place changed while the feed stayed active", () => {
    let live = "mission";
    const where = () => live;
    const view = render(feed(true, "mission", where));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 0, height: 300 };
    stub(scroller, geometry);
    live = "home";
    view.rerender(feed(true, "home", where)); // back in the other tab, `active` never turned false
    geometry.top = 400;
    fireEvent.scroll(scroller); // the reader moves on, nothing re-renders
    live = "mission";
    geometry.top = 0;
    view.rerender(feed(true, "mission", where));
    expect(geometry.top).toBe(400);
  });

  // @covers FR-01.86
  it("does not snap a reader the auto-scroll treats as scrolled away back to the end", () => {
    auto.atBottom = false;
    const view = render(feed(true, "home"));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 650, height: 300 }; // 50px from the end: inside the end band, but the reader left the end
    stub(scroller, geometry);
    fireEvent.scroll(scroller);
    geometry.top = 0;
    view.rerender(feed(true, "mission"));
    expect(geometry.top).toBe(650);
  });

  // @covers FR-01.86
  it("puts the first visible message back at the same offset after the place changed", () => {
    const view = render(feed(true, "home"));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 250, height: 300 };
    stub(scroller, geometry);
    fireEvent.scroll(scroller); // the reader is at 250: message 2 is the first one in view, 50px above the edge
    geometry.top = 0; // the pane was hidden and moved: the browser dropped the offset
    view.rerender(feed(true, "mission"));
    expect(geometry.top).toBe(250);
  });

  // @covers FR-01.86
  it("records nothing in the render between a move and its restore (the moved scroller reads 0 there)", () => {
    let live = "mission";
    const where = () => live;
    const view = render(feed(true, "mission", where));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 250, height: 300 };
    stub(scroller, geometry);
    fireEvent.scroll(scroller);
    live = "home"; // the container was moved: the browser reset the offset, React has not re-rendered with the new place yet
    geometry.top = 0;
    view.rerender(feed(true, "mission", where)); // the stale render: its after-render record must not take the 0
    view.rerender(feed(true, "home", where));
    expect(geometry.top).toBe(250);
  });

  // @covers FR-01.86
  it("keeps part of the anchor message in view when it is shorter in the new place than what was scrolled past", () => {
    const view = render(feed(true, "home"));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 280, height: 300 };
    stub(scroller, geometry);
    fireEvent.scroll(scroller); // message 2 is the first in view, 80px of it already above the edge
    const rows = Array.from(scroller.querySelectorAll<HTMLElement>("[data-row-key]"));
    rows.forEach((row, i) => { row.getBoundingClientRect = () => ({ top: i * 40 - geometry.top, bottom: (i + 1) * 40 - geometry.top, left: 0, right: 0, width: 0, height: 40, x: 0, y: 0, toJSON: () => ({}) }); }); // a wider column: shorter rows
    geometry.top = 0;
    view.rerender(feed(true, "mission"));
    expect(geometry.top).toBeGreaterThanOrEqual(80); // message 2 starts at 80
    expect(geometry.top).toBeLessThan(120); // and ends at 120: some of it is still below the edge
  });

  // @covers FR-01.86
  it("keeps the same message in view when the new place has other row heights", () => {
    const view = render(feed(true, "home"));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 250, height: 300 };
    stub(scroller, geometry);
    fireEvent.scroll(scroller);
    geometry.top = 0;
    const rows = scroller.querySelectorAll<HTMLElement>("[data-row-key]");
    rows.forEach((row, i) => { row.getBoundingClientRect = () => ({ top: i * 150 - geometry.top, bottom: (i + 1) * 150 - geometry.top, left: 0, right: 0, width: 0, height: 150, x: 0, y: 0, toJSON: () => ({}) }); }); // wrapped rows: taller
    view.rerender(feed(true, "mission"));
    expect(geometry.top).toBe(350); // message 2 starts at 300 now; it must sit 50px above the edge again
  });

  // @covers FR-01.86
  it("re-pins the end when the reader was at the end", () => {
    const view = render(feed(true, "home"));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 700, height: 300 };
    stub(scroller, geometry);
    fireEvent.scroll(scroller);
    geometry.top = 0;
    view.rerender(feed(true, "mission"));
    expect(geometry.top).toBe(700);
  });

  // @covers FR-01.86
  it("restores when the feed turns active again on the same place", () => {
    const view = render(feed(true, "home"));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 400, height: 300 };
    stub(scroller, geometry);
    fireEvent.scroll(scroller);
    view.rerender(feed(false, "home"));
    geometry.top = 0;
    geometry.height = 0; // hidden: a hidden scroller never overwrites the record
    fireEvent.scroll(scroller);
    geometry.height = 300;
    view.rerender(feed(true, "home"));
    expect(geometry.top).toBe(400);
  });

  // @covers FR-01.86
  it("does not touch the position when nothing changed", () => {
    const view = render(feed(true, "home"));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 250, height: 300 };
    stub(scroller, geometry);
    fireEvent.scroll(scroller);
    geometry.top = 120; // the reader moved on without a scroll event reaching the feed yet
    view.rerender(feed(true, "home"));
    expect(geometry.top).toBe(120);
  });

  // @covers FR-01.86
  it("does not record while inactive", () => {
    const view = render(feed(false, "home"));
    const scroller = view.getByTestId("chat-feed");
    const geometry = { top: 400, height: 300 };
    stub(scroller, geometry);
    fireEvent.scroll(scroller);
    geometry.top = 0;
    view.rerender(feed(true, "home")); // the record is still the initial "at the end"
    expect(geometry.top).toBe(700);
  });
});
