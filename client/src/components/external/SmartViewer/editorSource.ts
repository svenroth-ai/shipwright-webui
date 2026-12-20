/*
 * editorSource.ts — what MarkdownEditorDialog edits: where the text comes from,
 * how it is saved and which surface shows it (FR-01.81). Two sources exist: a
 * project markdown file (`MarkdownEditorModal`, rich text) and an assistant's
 * SKILL.md (`components/org/assistant/skillEditorSource.ts`, plain text).
 */
import type { ReactNode } from "react";

export interface EditorSource<R> {
  /** Shown in the dialog's header. */
  title: string;
  /** A user-facing raw editor label when the filename is technical. */
  rawLabel?: string;
  /** `rich`: the TipTap editor. `raw`: a plain text area that changes no byte the operator did not change. */
  mode: "rich" | "raw";
  /** The text and the version the save sends back as its precondition. */
  load(): Promise<{ text: string; version: string }>;
  /** Throws `MarkdownConflictError` when the file changed since `version`. */
  save(text: string, version: string): Promise<R>;
  describeError?(err: unknown): string;
  /** Raw mode: keeps a copy of the unsaved draft under this key (`keptDraft`). */
  draftKey?: string;
  /** The "what saving does not do" note; default: the project file's commit reminder. */
  note?: ReactNode;
  conflictNote?: ReactNode;
  errorPrefix?: string;
  reloadLabel?: string;
  savingLabel?: string;
}
