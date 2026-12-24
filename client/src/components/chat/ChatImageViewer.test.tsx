/*
 * An image of a message opens large and closes again (FR-01.86).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ChatImageViewer } from "./ChatImageViewer";

const URL = "/api/chat/t1/image/img-1766400000000-0123abcd.png";
const show = (onError = vi.fn()) => render(<ChatImageViewer url={URL} onError={onError} />);
const opener = () => screen.getByTestId("chat-image-open");

describe("an image of a message", () => {
  // @covers FR-01.86
  it("is a control that opens the same image large, with a name and a close control", () => {
    show();
    expect(screen.queryByTestId("chat-image-view")).toBeNull();
    fireEvent.click(opener());
    const view = screen.getByTestId("chat-image-view");
    expect(view).toHaveAttribute("role", "dialog");
    expect(view).toHaveAccessibleName("Attached image");
    expect(screen.getByTestId("chat-image-large")).toHaveAttribute("src", URL);
    expect(screen.getByTestId("chat-image-close")).toHaveAccessibleName("Close image");
  });

  // @covers FR-01.86
  it("closes with the close control, with Escape and with a touch beside the image, not with one on the image", () => {
    show();
    fireEvent.click(opener());
    fireEvent.click(screen.getByTestId("chat-image-large"));
    expect(screen.getByTestId("chat-image-view")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("chat-image-view"));
    expect(screen.queryByTestId("chat-image-view")).toBeNull();
    fireEvent.click(opener());
    fireEvent.keyDown(screen.getByTestId("chat-image-view"), { key: "Escape" });
    expect(screen.queryByTestId("chat-image-view")).toBeNull();
    fireEvent.click(opener());
    fireEvent.click(screen.getByTestId("chat-image-close"));
    expect(screen.queryByTestId("chat-image-view")).toBeNull();
  });

  // @covers FR-01.86
  it("reports a picture that cannot be loaded", () => {
    const onError = vi.fn();
    show(onError);
    fireEvent.error(opener().querySelector("img")!);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
