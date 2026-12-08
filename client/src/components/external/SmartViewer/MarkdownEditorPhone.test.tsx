/*
 * The editor on a phone (FR-01.38): the shared sheet title bar, a short title,
 * and a formatting row that does not take the focus (and with it the soft
 * keyboard) away from the text. Layout itself is proven in the browser
 * (e2e/flows/118-md-editor-phone.spec.ts).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as Dialog from "@radix-ui/react-dialog";
import { Editor } from "@tiptap/react";

import { buildEditorExtensions } from "../../../lib/markdownTiptap";
import { installViewport } from "../../../test/viewport";
import { MEDIUM_MIN_PX } from "../../../lib/widthClass";
import { MarkdownEditorHeader } from "./MarkdownEditorHeader";
import { MarkdownEditorTools } from "./MarkdownEditorTools";

const header = () =>
  render(
    <Dialog.Root open>
      <Dialog.Content aria-describedby={undefined}>
        <MarkdownEditorHeader path="docs/guide/README.md" busy={false} />
      </Dialog.Content>
    </Dialog.Root>,
  );

let restore: (() => void) | undefined;

afterEach(() => {
  cleanup();
  restore?.();
});

describe("editor title bar", () => {
  it("is the shared sheet bar with 'Edit <file name>' on a phone", () => {
    restore = installViewport({ width: 390, touch: true });
    header();
    const title = screen.getByRole("heading", { name: "Edit README.md" });
    expect(title.className).toContain("sw-sheet-title");
    expect(title.getAttribute("title")).toBe("docs/guide/README.md");
    expect(screen.getByTestId("markdown-editor-close").className).toContain("sw-sheet-close");
  });

  it("keeps the file path on the desktop", () => {
    restore = installViewport({ width: 1440 });
    header();
    const title = screen.getByRole("heading", { name: "docs/guide/README.md" });
    expect(title.className).not.toContain("sw-sheet-title");
  });
});

describe("formatting row focus", () => {
  const mount = () => {
    const editor = new Editor({ extensions: buildEditorExtensions(), content: "text" });
    render(<MarkdownEditorTools editor={editor} />);
    return screen.getByTestId("md-tb-bold");
  };

  it("does not take the focus from the text on touch", () => {
    restore = installViewport({ width: 390, touch: true });
    // fireEvent returns false when the default (moving the focus) was prevented
    expect(fireEvent.mouseDown(mount())).toBe(false);
  });

  it("behaves as before with a mouse", () => {
    restore = installViewport({ width: 1440 });
    expect(fireEvent.mouseDown(mount())).toBe(true);
  });
});

// The stylesheet cannot read the constant the title bar decides with.
it("the stylesheet's phone width matches the width classes", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles/md-editor-touch.css"), "utf8");
  const widths = [...css.matchAll(/max-width:\s*(\d+)px/g)].map((m) => Number(m[1]));
  expect(widths.length).toBeGreaterThan(0);
  expect(new Set(widths)).toEqual(new Set([MEDIUM_MIN_PX - 1]));
});
