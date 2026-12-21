/*
 * FormDialog — a form dialog that is a full-height bottom sheet on a phone
 * (FR-01.38); else the centred dialog. `fit` makes the sheet as high as a short
 * form needs.
 *
 * `children` is the same form in both: its first child is the scrolling field
 * list, its last child the button bar. `header` is the desktop dialog's header
 * (with its own Dialog.Title); left out, the dialog shows the title, the
 * subtitle and a close button. The sheet brings its title and close button.
 * The form is chosen when the dialog opens: turning the phone while typing must
 * not rebuild the form under the person's fingers. The sheet is pinned: it does
 * not become a side panel, and a drag on its head does not throw the input away.
 * Styles: styles/board.css `.form-sheet`.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useWidthClass } from "../../hooks/useWidthClass";
import { useOpenerFocusReturn } from "../../hooks/useOpenerFocusReturn";
import { Sheet } from "./Sheet";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  testId: string;
  title: string;
  subtitle: string;
  /** Desktop dialog box. */
  className: string;
  /** Optional surface styling for the phone sheet. */
  sheetClassName?: string;
  header?: ReactNode;
  /** "form" = the grey-beige form ground, "plain" = white. */
  ground?: "form" | "plain" | "leadwright";
  /** The sheet is as high as its content, not the full screen. */
  fit?: boolean;
  /**
   * Id of an element in `children` read out with the title; `null` = no
   * description. Left out, Radix links the header's own Dialog.Description.
   */
  describedBy?: string | null;
  children: ReactNode;
}

function DefaultHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-[var(--surface-form-divider,#c3b8ae)] px-5 py-3">
      <div className="min-w-0 flex-1">
        <Dialog.Title className="text-[16px] font-bold tracking-tight text-[var(--ink,#1c1917)]">{title}</Dialog.Title>
        <Dialog.Description className="mt-0.5 text-[12px] leading-[1.4] text-[var(--body,#44403c)] pointer-coarse:text-[13px]">{subtitle}</Dialog.Description>
      </div>
      <Dialog.Close asChild>
        <button
          type="button"
          aria-label="Close"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-[var(--body,#44403c)] hover:bg-[var(--surface-form-sunken-strong,#d9d3cc)] pointer-coarse:h-11 pointer-coarse:w-11"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </Dialog.Close>
    </div>
  );
}

export function FormDialog({
  open,
  onOpenChange,
  testId,
  title,
  subtitle,
  className,
  sheetClassName,
  header,
  ground = "form",
  fit = false,
  describedBy,
  children,
}: Props) {
  const leadwright = ground === "leadwright" ? "lw-form-surface" : undefined;
  const narrow = useWidthClass() === "compact";
  const returnFocus = useOpenerFocusReturn(open);
  const compactNow = narrow;
  const [atOpen, setAtOpen] = useState({ open, compact: compactNow });
  if (atOpen.open !== open) setAtOpen({ open, compact: compactNow });
  if (open ? atOpen.compact : compactNow) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title={title} initialDetent="full" fit={fit} pinned testId={testId} contentClassName={[leadwright, sheetClassName].filter(Boolean).join(" ")} describedBy={describedBy ?? undefined}>
        <div className={`form-sheet form-sheet--${ground === "leadwright" ? "form" : ground}`}>
          <p className="form-sheet-subtitle">{subtitle}</p>
          {children}
        </div>
      </Sheet>
    );
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="form-dialog-overlay fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          className={leadwright ? className + " " + leadwright : className}
          data-testid={testId}
          onCloseAutoFocus={returnFocus.onCloseAutoFocus}
          // an explicit `undefined` would cut the link to the header's description
          {...(describedBy === undefined ? {} : { "aria-describedby": describedBy ?? undefined })}
        >
          {header === undefined ? <DefaultHeader title={title} subtitle={subtitle} /> : header}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
