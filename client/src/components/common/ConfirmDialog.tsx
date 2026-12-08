/*
 * ConfirmDialog — a yes/no question over whatever is open: the look of the app's
 * confirm dialogs with the shared buttons, so both choices are finger-sized.
 * Render it inside the dialog it interrupts, so Radix stacks the two layers.
 * The safe choice has the focus and is what Escape does.
 */
import * as Dialog from "@radix-ui/react-dialog";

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
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onKeep()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/30" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-[61] w-[440px] max-w-[min(92vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-card,12px)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-xl"
          data-testid={testId}
        >
          <Dialog.Title className="m-0 text-base font-semibold text-[var(--color-text)]">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-[var(--color-text)]">{text}</Dialog.Description>
          <div className="mt-4 flex gap-3">
            <button type="button" className="btn-outline flex-1" onClick={onKeep} data-testid={`${testId}-keep`}>
              {keepLabel}
            </button>
            <button type="button" className="btn-outline btn-outline--danger flex-1" onClick={onConfirm} data-testid={`${testId}-confirm`}>
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
