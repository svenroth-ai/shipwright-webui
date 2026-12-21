/*
 * ConfirmDialog — a yes/no question over whatever is open, laid out like the
 * prototype's confirm: on a phone the shell's bottom sheet (grab handle, title
 * bar with close), wider a centred dialog with the same title bar; both end in a
 * divider and the two shared buttons. Closing it any way means "keep".
 * Render it inside the dialog it interrupts, so Radix stacks the two layers.
 * Not FormDialog: its sheet is pinned (no grab handle, no swipe) and its header
 * carries a subtitle and a line under the title.
 * Styles: styles/sheet.css `.sw-confirm`.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { useWidthClass } from "../../hooks/useWidthClass";
import { Sheet } from "./Sheet";

interface Props {
  open: boolean;
  leadwright?: boolean;
  title: string;
  text: ReactNode;
  confirmIcon?: ReactNode;
  tone?: "primary" | "danger";
  keepLabel: string;
  confirmLabel: string;
  onKeep: () => void;
  onConfirm: () => void;
  testId: string;
  /** Where a caller's dialog and buttons already have their own test ids. */
  testIds?: { dialog: string; keep: string; confirm: string };
}

export function ConfirmDialog({ open, leadwright, title, text, confirmIcon, tone = "danger", keepLabel, confirmLabel, onKeep, onConfirm, testId, testIds }: Props) {
  const compactNow = useWidthClass() === "compact";
  // Chosen when it opens: turning the phone must not remount the question.
  const [atOpen, setAtOpen] = useState({ open, compact: compactNow });
  if (atOpen.open !== open) setAtOpen({ open, compact: compactNow });
  const phone = open ? atOpen.compact : compactNow;
  const textId = useId();
  const ids = testIds ?? { dialog: testId, keep: `${testId}-keep`, confirm: `${testId}-confirm` };
  const onOpenChange = (next: boolean) => !next && onKeep();
  const content = (
    <>
      <p className="sw-confirm-text" id={textId}>{text}</p>
      <div className="sw-confirm-foot">
        <button type="button" className="btn-outline" onClick={onKeep} data-testid={ids.keep}>
          {keepLabel}
        </button>
        <button type="button" className={tone === "primary" ? "btn-primary" : "btn-outline btn-outline--danger"} onClick={onConfirm} data-testid={ids.confirm}>
          {confirmIcon}
          {confirmLabel}
        </button>
      </div>
    </>
  );
  if (phone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title={title} testId={ids.dialog} contentClassName={leadwright ? "lw-form-surface" : undefined} describedBy={textId}>
        <div className="sw-confirm">{content}</div>
      </Sheet>
    );
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sw-sheet-scrim" />
        <Dialog.Content className={leadwright ? "sw-confirm sw-confirm--dialog lw-form-surface" : "sw-confirm sw-confirm--dialog"} data-testid={ids.dialog} aria-describedby={textId}>
          <div className="sw-sheet-bar">
            <Dialog.Title className="sw-sheet-title m-0">{title}</Dialog.Title>
            <Dialog.Close className="sw-sheet-close" aria-label="Close">
              <X size={18} aria-hidden="true" />
            </Dialog.Close>
          </div>
          {content}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
