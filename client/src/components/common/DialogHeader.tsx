/*
 * DialogHeader — the title row with its close button of a centred dialog whose
 * phone form is the shared sheet (FormDialog `header`), used by the Org pages'
 * dialogs (FR-01.71). `icon` stands before the title; `mono` for a file name.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export function DialogHeader({ title, icon, mono = false, closeTestId, description }: { title: string; description: string; icon?: ReactNode; mono?: boolean; closeTestId?: string }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--color-border,#e0dbd4)] px-4 py-2.5">
      {icon}
      <Dialog.Title
        data-dialog-heading
        title={title}
        className={`min-w-0 flex-1 truncate text-[var(--color-text,#1a1a1a)] ${mono ? "font-mono text-[12px]" : "text-[13px] font-semibold"}`}
      >
        {title}
      </Dialog.Title>
      <Dialog.Description className="sr-only">{description}</Dialog.Description>
      <Dialog.Close asChild>
        <button
          type="button"
          aria-label="Close"
          data-testid={closeTestId}
          className="rounded-[6px] p-1 text-[var(--color-muted,#6b7280)] hover:bg-[var(--color-muted-bg,#ede8e1)] hover:text-[var(--color-text,#1a1a1a)] pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </Dialog.Close>
    </div>
  );
}
