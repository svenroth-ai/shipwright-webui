/*
 * MarkdownEditorTools — the formatting row (with its table row and table-source
 * panel) as one block, so a phone can put it under the text, directly above the
 * soft keyboard (styles/md-editor-touch.css). On a desktop the wrapper draws
 * nothing (`display: contents`).
 */
import type { MouseEvent } from "react";
import type { Editor } from "@tiptap/react";

import { useInputMode } from "../../../hooks/useWidthClass";
import { MarkdownEditorToolbar } from "./MarkdownEditorToolbar";

/** A tap on a button must not move the focus out of the text: that closes the keyboard. */
function keepTextFocus(e: MouseEvent) {
  if ((e.target as Element).closest("button")) e.preventDefault();
}

export function MarkdownEditorTools({ editor }: { editor: Editor | null }) {
  const touch = useInputMode() === "touch";
  return (
    <div className="mde-tools" onMouseDown={touch ? keepTextFocus : undefined}>
      <MarkdownEditorToolbar editor={editor} />
    </div>
  );
}
