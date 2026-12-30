import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MarkdownBoundary } from "./MarkdownBoundary";
import { MarkdownText } from "./MarkdownText";

function Body({ text }: { text: string }) {
  if (text === "bad") throw new RangeError("Maximum call stack size exceeded");
  return <em>{text}</em>;
}
const view = (text: string) => (
  <MarkdownBoundary text={text}>
    <Body text={text} />
  </MarkdownBoundary>
);

describe("one text's Markdown that the renderer fails on", () => {
  it("is shown plain, adds nothing around a good one, and the next text is tried afresh", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { container, rerender } = render(view("good"));
    expect(container.innerHTML).toBe("<em>good</em>");
    rerender(view("bad"));
    expect(screen.getByText("bad").tagName).toBe("P");
    rerender(view("good again"));
    expect(container.innerHTML).toBe("<em>good again</em>");
    vi.mocked(console.error).mockRestore();
  });

  it("draws an ordinary nested list and shows a text nested hundreds deep plain", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const list = render(<MarkdownText text={"- a\n  - b\n    - c"} />);
    expect(list.container.querySelectorAll("ul")).toHaveLength(3);
    for (const hostile of [`${"- ".repeat(300)}x`, `${">".repeat(300)}x`]) {
      const { container, unmount } = render(<MarkdownText text={hostile} />);
      expect(container.querySelector("ul, blockquote")).toBeNull();
      expect(container.textContent).toBe(hostile);
      unmount();
    }
    vi.mocked(console.error).mockRestore();
  });
});
