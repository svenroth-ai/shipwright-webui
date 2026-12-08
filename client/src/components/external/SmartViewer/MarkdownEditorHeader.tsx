/*
 * MarkdownEditorHeader — title row of the markdown editor dialog: the file path
 * and a close button (extracted from MarkdownEditorModal.tsx, iterate-2026-11-17-
 * md-editor-table-editing, to keep the modal under its bloat ceiling).
 * On a phone it is the shared sheet title bar with "Edit <file name>" (FR-01.38).
 * Only classes and text differ, so turning the device remounts nothing.
 */

import * as Dialog from "@radix-ui/react-dialog";
import { FileText, X } from "lucide-react";

import { useWidthClass } from "../../../hooks/useWidthClass";

export function MarkdownEditorHeader({ path, busy }: { path: string; busy: boolean }) {
  const phone = useWidthClass() === "compact";
  return (
    <div className={phone ? "mde-head sw-sheet-bar shrink-0" : "mde-head flex items-center gap-2 border-b border-[var(--color-border,#e0dbd4)] px-4 py-2.5"}>
      {!phone && <FileText size={14} className="shrink-0 text-[var(--color-accent,#857568)]" aria-hidden="true" />}
      <Dialog.Title
        className={phone ? "sw-sheet-title m-0" : "min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--color-text,#1a1a1a)]"}
        title={path}
      >
        {phone ? `Edit ${path.split("/").pop()}` : path}
      </Dialog.Title>
      <Dialog.Close asChild>
        <button
          type="button"
          aria-label="Close"
          disabled={busy}
          data-testid="markdown-editor-close"
          className={
            phone
              ? "sw-sheet-close shrink-0 disabled:opacity-50"
              : "mde-close rounded-[6px] p-1 text-[var(--color-muted,#6b7280)] hover:bg-[var(--color-muted-bg,#ede8e1)] hover:text-[var(--color-text,#1a1a1a)] disabled:opacity-50"
          }
        >
          <X size={phone ? 18 : 14} />
        </button>
      </Dialog.Close>
    </div>
  );
}
