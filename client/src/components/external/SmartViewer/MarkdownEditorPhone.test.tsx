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
import { MarkdownEditorHeader } from "./MarkdownEditorHeader";
import { MarkdownEditorTools } from "./MarkdownEditorTools";
import { PHONE_EDITOR_QUERY } from "./usePhoneEditorLayout";

const header = () =>
  render(
    <Dialog.Root open>
      <Dialog.Content aria-describedby={undefined}>
        <MarkdownEditorHeader path="docs/guide/README.md" busy={false} />
      </Dialog.Content>
    </Dialog.Root>,
  );

let restore: (() => void) | undefined;

/** Width and pointer only; a comma list matches when one of its parts does. */
function installViewport({ width, touch = false }: { width: number; touch?: boolean }): () => void {
  const original = window.matchMedia;
  const one = (query: string) =>
    query.split(" and ").every((part) => {
      const min = /min-width:\s*(\d+)px/.exec(part);
      if (min) return width >= Number(min[1]);
      const max = /max-width:\s*(\d+)px/.exec(part);
      if (max) return width <= Number(max[1]);
      return part.includes("pointer: coarse") && touch;
    });
  window.matchMedia = ((query: string) => ({
    matches: query.split(", ").some(one),
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

afterEach(() => {
  cleanup();
  restore?.();
});

describe("editor title bar", () => {
  // @covers FR-01.38
  it("is the shared sheet bar with 'Edit <file name>' on a phone", () => {
    restore = installViewport({ width: 390, touch: true });
    header();
    const title = screen.getByRole("heading", { name: "Edit README.md" });
    expect(title.className).toContain("sw-sheet-title");
    expect(title.getAttribute("title")).toBe("docs/guide/README.md");
    expect(screen.getByTestId("markdown-editor-close").className).toContain("sw-sheet-close");
  });

  // @covers FR-01.38
  it.each([1440, 500])("keeps the file path with a mouse at %i px", (width) => {
    restore = installViewport({ width });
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

  // @covers FR-01.38
  it("does not take the focus from the text on touch", () => {
    restore = installViewport({ width: 390, touch: true });
    // fireEvent returns false when the default (moving the focus) was prevented
    expect(fireEvent.mouseDown(mount())).toBe(false);
  });

  // @covers FR-01.38
  it("behaves as before with a mouse", () => {
    restore = installViewport({ width: 1440 });
    expect(fireEvent.mouseDown(mount())).toBe(true);
  });
});

// @covers FR-01.38
it("the follow-up queries use the same breakpoints", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles/md-editor-touch.css"), "utf8");
  const widest = [...PHONE_EDITOR_QUERY.matchAll(/max-width: (\d+)px/g)][0][1];
  const low = [...PHONE_EDITOR_QUERY.matchAll(/max-height: (\d+)px/g)][0][1];
  const queries = css.split("\n").filter((line) => line.startsWith("@media"));
  for (const line of queries) {
    for (const [, px] of line.matchAll(/max-width: (\d+)px/g)) expect(px).toBe(widest);
  }
  // the sideways rule starts at the height that makes a screen a phone
  expect(queries.some((l) => l.includes(`(max-height: ${low}px) and (min-width:`))).toBe(true);
});

// The stylesheet and the title bar must switch on the same condition.
// @covers FR-01.38
it("the stylesheet's phone condition is the one the title bar uses", () => {
  const css = readFileSync(resolve(process.cwd(), "src/styles/md-editor-touch.css"), "utf8");
  expect(css).toContain(`@media ${PHONE_EDITOR_QUERY} {`);
});
