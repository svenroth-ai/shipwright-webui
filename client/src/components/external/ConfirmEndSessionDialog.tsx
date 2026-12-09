/*
 * ConfirmEndSessionDialog — asked before Done ends the terminal of a work card
 * (FR-01.82). Same look as ConfirmDeleteDialog. Events stop here: React bubbles
 * them out of the portal to the card, which would open the task or start a drag.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { createPortal } from "react-dom";

import { useInputMode } from "../../hooks/useWidthClass";
import { ConfirmDialog } from "../common/ConfirmDialog";

interface Props {
  title: string;
  onConfirm: () => void;
  onCancel: () => void;
}

const stop = (ev: { stopPropagation: () => void }) => ev.stopPropagation();

export function ConfirmEndSessionDialog({ title, onConfirm, onCancel }: Props) {
  const touch = useInputMode() === "touch";
  const text = (
    <>
      <span className="font-medium">{title}</span> was started by an assistant and its terminal is still open.
      Moving it to Done ends that terminal and any session running in it.
    </>
  );
  if (touch) {
    // Portalled so the event guard never lands inside a table row's markup.
    return createPortal(
      <div className="contents" onClick={stop} onKeyDown={stop} onPointerDown={stop} onMouseDown={stop} onTouchStart={stop}>
        <ConfirmDialog
          open
          title="End the running session?"
          text={text}
          keepLabel="Cancel"
          confirmLabel="End session and mark done"
          onKeep={onCancel}
          onConfirm={onConfirm}
          testId="confirm-end-session"
          testIds={{ dialog: "confirm-end-session-dialog", keep: "confirm-end-session-cancel", confirm: "confirm-end-session-confirm" }}
        />
      </div>,
      document.body,
    );
  }
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" onClick={stop} />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-50 w-[440px] max-w-[min(95vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-xl"
          style={{ borderRadius: "var(--radius)" }}
          data-testid="confirm-end-session-dialog"
          onClick={stop}
          onKeyDown={stop}
          onPointerDown={stop}
          onMouseDown={stop}
          onTouchStart={stop}
        >
          <Dialog.Title className="text-base font-semibold text-[var(--color-text)]">End the running session?</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-[var(--color-text)]">
            {text}
          </Dialog.Description>
          <div className="sw-dialog-actions mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="sw-btn border border-[var(--color-border)] bg-white px-3 py-1 text-sm text-[var(--color-text)] hover:bg-inset"
              style={{ borderRadius: "var(--radius-button)" }}
              data-testid="confirm-end-session-cancel"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="sw-btn bg-err px-3 py-1 text-sm text-white hover:bg-[var(--err-solid)]"
              style={{ borderRadius: "var(--radius-button)" }}
              data-testid="confirm-end-session-confirm"
            >
              End session and mark done
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
