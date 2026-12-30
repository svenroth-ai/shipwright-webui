/*
 * MarkdownEditorModal — TipTap rich-text editor for a project markdown file
 * (iterate-2026-06-03-smartviewer-markdown-editor, FR-01.34). "Rich editing,
 * Markdown saved." The dialog is `MarkdownEditorDialog`; this is its
 * project-file source: load with the on-disk content hash, save with If-Match.
 */

import { useMemo } from "react";

import { loadMarkdownForEdit, saveMarkdown } from "../../../lib/markdownFileApi";
import { useInertProject } from "../inertContent";
import { MarkdownEditorDialog } from "./MarkdownEditorDialog";
import type { EditorSource } from "./editorSource";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  /** Project-root-relative POSIX path of the markdown file. */
  path: string;
  /** Called after a successful write so the parent re-fetches the preview. */
  onSaved: () => void;
}

export function MarkdownEditorModal({ open, onOpenChange, projectId, path, onSaved }: Props) {
  // A 2.0 project's file is edited as text: the rich editor draws diagrams and loads images.
  const inert = useInertProject(projectId);
  const source = useMemo<EditorSource<unknown>>(
    () => ({
      title: path,
      mode: inert ? "raw" : "rich",
      load: async () => {
        const res = await loadMarkdownForEdit(projectId, path);
        return { text: res.text, version: res.fingerprint };
      },
      save: (text, version) => saveMarkdown(projectId, path, text, version),
    }),
    [projectId, path, inert],
  );
  return <MarkdownEditorDialog open={open} onOpenChange={onOpenChange} source={source} onSaved={onSaved} />;
}
