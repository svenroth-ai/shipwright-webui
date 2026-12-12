import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Editor } from "@tiptap/react";
import { buildEditorExtensions } from "../../../lib/markdownTiptap";
import { MarkdownEditorTableBar } from "./MarkdownEditorTableBar";

const TABLE = "| Name | Score |\n| --- | --- |\n| Delta | 3 |\n| Gamma | 7 |";
const editors: Editor[] = [];

function openTable() {
  const editor = new Editor({ element: document.createElement("div"), extensions: buildEditorExtensions(), content: TABLE });
  editors.push(editor);
  let firstBodyCell: number | undefined;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "tableCell" && firstBodyCell === undefined) firstBodyCell = pos + 2;
  });
  expect(firstBodyCell).toBeDefined();
  editor.commands.setTextSelection(firstBodyCell!);
  render(<MarkdownEditorTableBar editor={editor} />);
  return { editor, bar: within(screen.getByRole("toolbar", { name: "Table" })) };
}

afterEach(() => {
  cleanup();
  for (const editor of editors.splice(0)) editor.destroy();
});

describe("Markdown table tools", () => {
  // @covers FR-01.35
  it.each([
    ["Insert row above", 4, 2],
    ["Insert row below", 4, 2],
    ["Insert column to the left", 3, 3],
    ["Insert column to the right", 3, 3],
    ["Delete row", 2, 2],
    ["Delete column", 3, 1],
  ] as const)("%s preserves an editable table of the expected size", (name, rows, columns) => {
    const { editor, bar } = openTable();
    const button = bar.getByRole("button", { name, exact: true });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    const table = editor.state.doc.firstChild!;
    expect(table.type.name).toBe("table");
    expect(table.childCount).toBe(rows);
    expect(table.firstChild?.childCount).toBe(columns);
  });

  // @covers FR-01.35
  it.each(["left", "center", "right"] as const)("Align %s marks the active column", direction => {
    const { editor, bar } = openTable();
    const button = bar.getByRole("button", { name: `Align ${direction}`, exact: true });
    fireEvent.click(button);
    expect(editor.getAttributes("tableCell").align).toBe(direction);
    expect(button).toHaveAttribute("aria-pressed", "true");
  });

  // @covers FR-01.35
  it("removes the table through the English Delete table action", () => {
    const { editor, bar } = openTable();
    fireEvent.click(bar.getByRole("button", { name: "Delete table", exact: true }));
    expect(editor.state.doc.firstChild?.type.name).not.toBe("table");
    expect(screen.queryByRole("toolbar", { name: "Table" })).not.toBeInTheDocument();
  });

  // @covers FR-01.35
  it("explains a bad column count and leaves Apply disabled", () => {
    const { bar } = openTable();
    fireEvent.click(bar.getByRole("button", { name: "As Markdown", exact: true }));
    const panel = within(screen.getByTestId("md-table-source-panel"));
    expect(panel.getByRole("button", { name: "Apply" })).toBeEnabled();
    fireEvent.change(panel.getByRole("textbox", { name: "Table as Markdown" }), { target: { value: "| a | b |\n| - | - |\n| 1 |" } });
    expect(panel.getByText("Row 3 has 1 column; expected 2.")).toBeVisible();
    expect(panel.getByRole("button", { name: "Apply" })).toBeDisabled();
  });
});
