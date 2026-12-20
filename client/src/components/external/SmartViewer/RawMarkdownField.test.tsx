import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { RawMarkdownField } from "./RawMarkdownField";

function editor(initial: string) {
  function Fixture() {
    const [value, change] = useState(initial);
    return <RawMarkdownField label="Instructions" value={value} onChange={change} />;
  }
  render(<Fixture />);
  return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Instructions" });
}

// @covers FR-01.81
it("switches and removes formatting without changing unrelated text", () => {
  const input = editor("Title\n\n- First\n- Second\n\nOther");
  input.setSelectionRange(1, 1);
  fireEvent.click(screen.getByRole("button", { name: "Heading 2" }));
  expect(input).toHaveValue("## Title\n\n- First\n- Second\n\nOther");
  fireEvent.click(screen.getByRole("button", { name: "Heading 3" }));
  expect(input).toHaveValue("### Title\n\n- First\n- Second\n\nOther");
  fireEvent.click(screen.getByRole("button", { name: "Heading 3" }));
  input.setSelectionRange(8, 14);
  fireEvent.click(screen.getByRole("button", { name: "Numbered list" }));
  expect(input).toHaveValue("Title\n\n1. First\n- Second\n\nOther");
  fireEvent.click(screen.getByRole("button", { name: "Numbered list" }));
  expect(input).toHaveValue("Title\n\nFirst\n- Second\n\nOther");
});

// @covers FR-01.81
it("formats pasted Unicode separators without replacing them", () => {
  const line = "First\u2028second\u2029third";
  const input = editor(line);
  input.setSelectionRange(line.length, line.length);
  fireEvent.click(screen.getByRole("button", { name: "Heading 2" }));
  expect(input.value).toBe("## " + line);
  fireEvent.click(screen.getByRole("button", { name: "Heading 2" }));
  expect(input.value).toBe(line);
});

// @covers FR-01.81
it("renders a local preview without links, resource requests, raw HTML or a change to the selection", () => {
  const raw = "Keep this. [Example](https://example.test) ![Image](https://example.test/a.png) <iframe src='https://example.test'></iframe>";
  const input = editor(raw);
  input.setSelectionRange(0, 4);
  fireEvent.click(screen.getByRole("button", { name: "Bold" }));
  fireEvent.click(screen.getByRole("button", { name: "Preview" }));
  const preview = screen.getByRole("region", { name: "Instructions preview" });
  expect(preview.querySelector("strong")).toHaveTextContent("Keep");
  expect(preview.querySelector("a, img, iframe")).toBeNull();
  expect(preview).toHaveTextContent("Example");
  fireEvent.click(screen.getByRole("button", { name: "Back to writing" }));
  expect(input).toHaveFocus();
  expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe("Keep");
  fireEvent.click(screen.getByRole("button", { name: "Bold" }));
  expect(input.value).toBe(raw);
});
