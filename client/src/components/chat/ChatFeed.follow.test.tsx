/*
 * ChatFeed following the end (FR-01.86): going to the end is for a feed that is active AGAIN. New text arriving
 * must not repeat it, or a reader who has just started to scroll up is pulled back.
 */
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";

const auto = vi.hoisted(() => ({ toEnd: vi.fn(), detach: vi.fn() }));
// A new function on every render, as the real hook returns one.
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: () => auto.toEnd(), detach: auto.detach }) }));

import { ChatFeed } from "./ChatFeed";

const previews = { urlFor: () => null } as never;
const noop = () => undefined;
const text = (t: string): ChatItem[] => [{ kind: "assistant_text", id: "a1", text: t, done: false } as ChatItem];
const feed = (items: ChatItem[], active: boolean) => <ChatFeed items={items} running ready active={active} place="x" livePlace={() => "x"} previews={previews} onAnswer={noop} onPlan={noop} />;

const observers: Array<() => void> = [];
class FakeObserver {
  constructor(cb: () => void) { observers.push(cb); }
  observe(): void { /* driven by hand */ }
  disconnect(): void { /* nothing to release */ }
}
const height = (el: HTMLElement, value: number) => Object.defineProperty(el, "clientHeight", { configurable: true, get: () => value });

afterEach(() => {
  vi.unstubAllGlobals();
  observers.length = 0;
  auto.toEnd.mockClear();
  auto.detach.mockClear();
  sessionStorage.removeItem("assistant-chat-scroll:test-conversation");
  vi.restoreAllMocks();
});

describe("ChatFeed following the end", () => {
  it("restores only the saved conversation position after its messages return", () => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
    sessionStorage.setItem("assistant-chat-scroll:test-conversation", JSON.stringify({atEnd: false, anchor: null, offset: 0, top: 42}));
    const view = render(<ChatFeed items={[]} running={false} ready={false} active conversationScrollKey="test-conversation" previews={previews} onAnswer={noop} onPlan={noop} />);
    expect(auto.detach).not.toHaveBeenCalled();
    view.rerender(<ChatFeed items={text("restored conversation")} running={false} ready active conversationScrollKey="test-conversation" previews={previews} onAnswer={noop} onPlan={noop} />);
    expect(auto.detach).toHaveBeenCalledOnce();
    expect(view.getByTestId("chat-feed").scrollTop).toBe(42);
    view.unmount();
    auto.detach.mockClear();
    render(<ChatFeed items={text("another conversation")} running={false} ready active conversationScrollKey="other" previews={previews} onAnswer={noop} onPlan={noop} />);
    expect(auto.detach).not.toHaveBeenCalled();
  });
  // @covers FR-01.86
  it("goes to the end when the conversation loses height (the phone keyboard), while it is active", () => {
    vi.stubGlobal("ResizeObserver", FakeObserver);
    const view = render(feed(text("a"), true));
    const scroller = view.getByTestId("chat-feed");
    const resize = (h: number) => { height(scroller, h); observers.forEach((cb) => cb()); };
    resize(600);
    auto.toEnd.mockClear();
    resize(300);
    expect(auto.toEnd).toHaveBeenCalledTimes(1);
    resize(600);
    view.rerender(feed(text("a"), false)); // behind another tab
    auto.toEnd.mockClear();
    resize(300);
    expect(auto.toEnd).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("goes to the end when it is active again, not on every piece of streamed text", () => {
    const view = render(feed(text("a"), true));
    expect(auto.toEnd).toHaveBeenCalledTimes(1);
    view.rerender(feed(text("ab"), true));
    view.rerender(feed(text("abc"), true));
    expect(auto.toEnd).toHaveBeenCalledTimes(1);
    view.rerender(feed(text("abc"), false));
    view.rerender(feed(text("abcd"), true));
    expect(auto.toEnd).toHaveBeenCalledTimes(2);
  });
});
