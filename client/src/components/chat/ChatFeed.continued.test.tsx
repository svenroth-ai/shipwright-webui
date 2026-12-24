/*
 * ChatFeed.continued.test.tsx - the server's message that continues a turn after a restart shows as one muted line (FR-01.86).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChatFeed } from "./ChatFeed";
import { ImagePreviews } from "./chatImages";

describe("the continue line", () => {
  // @covers FR-01.86
  it("stands where the message is, instead of a bubble", () => {
    render(
      <ChatFeed
        items={[{ kind: "user", id: "u-1", text: "the fixed text", ts: 1, continued: true }]}
        running={false} ready active previews={new ImagePreviews()} onAnswer={() => undefined} onPlan={() => undefined}
      />,
    );
    expect(screen.getByTestId("chat-continued").textContent).toBe("Continued after a restart of the Command Center.");
    expect(screen.queryByTestId("chat-user")).toBeNull();
    expect(screen.queryByText("the fixed text")).toBeNull();
  });
});
