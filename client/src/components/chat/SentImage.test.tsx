import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { ChatFeed } from "./ChatFeed";
import { ImagePreviews } from "./chatImages";

const NAME = "img-1766400000000-0123abcd.png";
const item = { kind: "user", id: "u1", text: "look", images: [NAME], done: true } as unknown as ChatItem;
const feed = (previews: ImagePreviews) => render(
  <ChatFeed items={[item]} running={false} ready active place="x" livePlace={() => "x"} emptyHint="" previews={previews} compacting={false} onAnswer={() => undefined} onPlan={() => undefined} />,
);

describe("a sent image after a reload (unit 3a, R-10)", () => {
  // @covers FR-01.86
  it("is shown from the route, and a load that fails becomes the 'no longer kept' marker and is not asked for again", () => {
    feed(new ImagePreviews("t1"));
    const img = document.querySelector("img.chat-thumb") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(`/api/chat/t1/image/${NAME}`);
    fireEvent.error(img);
    expect(document.querySelector("img.chat-thumb")).toBeNull();
    expect(screen.getByTestId("chat-image-marker")).toHaveTextContent("image no longer kept");
  });

  // @covers FR-01.86
  it("without a task the plain marker stays", () => {
    feed(new ImagePreviews());
    expect(screen.getByTestId("chat-image-marker")).toHaveTextContent(/^image$/);
  });
});
