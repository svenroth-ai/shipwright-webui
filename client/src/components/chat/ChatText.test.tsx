/*
 * ChatText: the streaming cost rules (FR-01.86, E-16) and ChatFeed's hidden-pane rule (E-19).
 */
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../external/SmartViewer/MermaidRenderer", () => ({ MermaidRenderer: () => <div data-testid="mermaid-mock" /> }));
const auto = { isAtBottom: true, scrollToBottom: vi.fn() };
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => auto }));

import { ChatFeed } from "./ChatFeed";
import { ImagePreviews } from "./chatImages";
import { ChatText, STREAM_RENDER_MS } from "./ChatText";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); auto.isAtBottom = true; auto.scrollToBottom.mockClear(); });

describe("ChatText (E-16)", () => {
  // @covers FR-01.86
  it("a streaming reply is re-parsed at most every 200 ms and its final state is rendered when done", () => {
    const { rerender } = render(<ChatText text="one" done={false} />);
    expect(screen.getByTestId("chat-text")).toHaveTextContent("one");
    act(() => { vi.advanceTimersByTime(10); });
    rerender(<ChatText text="one two" done={false} />);
    rerender(<ChatText text="one two three" done={false} />);
    expect(screen.getByTestId("chat-text")).toHaveTextContent("one");
    expect(screen.getByTestId("chat-text")).not.toHaveTextContent("three");
    act(() => { vi.advanceTimersByTime(STREAM_RENDER_MS + 5); });
    expect(screen.getByTestId("chat-text")).toHaveTextContent("one two three");
    rerender(<ChatText text="one two three four" done />);
    expect(screen.getByTestId("chat-text")).toHaveTextContent("one two three four");
  });

  // @covers FR-01.86
  it("Mermaid is drawn only for a finished reply", () => {
    const text = "```mermaid\ngraph TD; A-->B\n```";
    const { rerender } = render(<ChatText text={text} done={false} />);
    expect(screen.queryByTestId("mermaid-mock")).toBeNull();
    rerender(<ChatText text={text} done />);
    expect(screen.getByTestId("mermaid-mock")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("a half-received code fence renders without an error", () => {
    expect(() => render(<ChatText text={"text\n\n```ts\nconst x = ("} done={false} />)).not.toThrow();
    expect(screen.getByTestId("chat-text")).toHaveTextContent("const x =");
  });
});

describe("ChatFeed hidden pane (E-19)", () => {
  const feed = (active: boolean) => <ChatFeed items={[]} running={false} ready active={active} previews={new ImagePreviews()} onAnswer={() => undefined} onPlan={() => undefined} />;

  // @covers FR-01.86
  it("coming back from another tab pins the feed to the bottom when the reader was at the bottom before", () => {
    const { rerender } = render(feed(true));
    auto.scrollToBottom.mockClear();
    rerender(feed(false));
    rerender(feed(true));
    expect(auto.scrollToBottom).toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a reader who had scrolled up keeps the place", () => {
    auto.isAtBottom = false;
    const { rerender } = render(feed(true));
    auto.scrollToBottom.mockClear();
    rerender(feed(false));
    rerender(feed(true));
    expect(auto.scrollToBottom).not.toHaveBeenCalled();
    expect(screen.getByTestId("chat-jump")).toBeInTheDocument();
  });
});
