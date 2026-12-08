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

import { useWidthClass } from "../../hooks/useWidthClass";
import { Sheet } from "./Sheet";

interface Props {
  open: boolean;
  title: string;
  text: string;
  keepLabel: string;
  confirmLabel: string;
  onKeep: () => void;
  onConfirm: () => void;
  testId: string;
}

export function ConfirmDialog({ open, title, text, keepLabel, confirmLabel, onKeep, onConfirm, testId }: Props) {
  const phone = useWidthClass() === "compact";
  const onOpenChange = (next: boolean) => !next && onKeep();
  const content = (
    <>
      <p className="sw-confirm-text">{text}</p>
      <div className="sw-confirm-foot">
        <button type="button" className="btn-outline" onClick={onKeep} data-testid={`${testId}-keep`}>
          {keepLabel}
        </button>
        <button type="button" className="btn-outline btn-outline--danger" onClick={onConfirm} data-testid={`${testId}-confirm`}>
          {confirmLabel}
        </button>
      </div>
    </>
  );
  if (phone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title={title} testId={testId}>
        <div className="sw-confirm">{content}</div>
      </Sheet>
    );
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sw-sheet-scrim" />
        <Dialog.Content className="sw-confirm sw-confirm--dialog" data-testid={testId} aria-describedby={undefined}>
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
