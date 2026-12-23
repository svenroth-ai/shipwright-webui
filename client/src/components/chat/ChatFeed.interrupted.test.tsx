/*
 * ChatFeed.interrupted.test.tsx - the muted line under a conversation whose last turn was cut off (FR-01.86).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChatFeed } from "./ChatFeed";
import { ImagePreviews } from "./chatImages";

const feed = (over: { interrupted?: boolean; running?: boolean }) => (
  <ChatFeed items={[{ kind: "user", id: "h-0-0", text: "q", ts: 1 }]} running={false} ready active previews={new ImagePreviews()} onAnswer={() => undefined} onPlan={() => undefined} {...over} />
);

describe("the interrupted-turn line", () => {
  // @covers FR-01.86
  it("stands at the end of the conversation", () => {
    render(feed({ interrupted: true }));
    const line = screen.getByTestId("chat-turn-interrupted");
    expect(line.textContent).toBe("This turn was interrupted");
    expect(screen.getByTestId("chat-column").lastElementChild).toBe(line);
  });

  // @covers FR-01.86
  it("is absent for a finished conversation, and gone while a turn runs", () => {
    const view = render(feed({}));
    expect(screen.queryByTestId("chat-turn-interrupted")).toBeNull();
    view.rerender(feed({ interrupted: true, running: true }));
    expect(screen.queryByTestId("chat-turn-interrupted")).toBeNull();
  });
});
