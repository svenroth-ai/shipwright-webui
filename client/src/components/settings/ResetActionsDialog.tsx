/*
 * Reset-actions confirmation modal (extracted from ActionsConfigRow,
 * iterate-2026-06-14-actions-config-ux).
 *
 * Uses Radix to match the rest of the WebUI (see
 * `external/ConfirmDeleteDialog.tsx`) instead of `window.confirm`, which
 * doesn't render in the WebUI palette and is awkward to test.
 */

import * as Dialog from "@radix-ui/react-dialog";

export interface ResetActionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectName: string;
  onConfirm: () => void;
  testIdSuffix: string;
}

export function ResetActionsDialog({
  open,
  onOpenChange,
  projectName,
  onConfirm,
  testIdSuffix,
}: ResetActionsDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        {/* above a phone sheet (z 61): project settings open this from inside one */}
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/30" />
        <Dialog.Content
          data-testid={`actions-config-reset-confirm-${testIdSuffix}`}
          // w-[min(440px,calc(100vw-32px))] — a bare 440px overflowed a 393px
          // phone viewport (found by the iterate-2026-09-09-phone-touch-
          // targets-plus-cta audit); clamps to the viewport width minus a
          // 16px gutter on each side instead of a fixed desktop width.
          className="fixed left-1/2 top-1/2 z-[71] w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 p-4 shadow-xl"
          style={{
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            borderRadius: "var(--radius)",
            boxShadow: "var(--shadow-card-hover)",
          }}
        >
          <Dialog.Title className="text-base font-semibold text-[var(--color-text)]">
            Reset actions.json?
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-[var(--color-text)]">
            Remove <span className="font-mono text-xs">.shipwright-webui/actions.json</span>{" "}
            from <span className="font-medium">{projectName}</span>? The project
            will fall back to the bundled default. The file on disk will be
            deleted.
          </Dialog.Description>
          <div className="sw-dialog-actions mt-4 flex justify-end gap-2">
            <Dialog.Close asChild>
              <button
                type="button"
                className="sw-btn inline-flex items-center bg-white px-3 py-1 text-sm text-[var(--color-text)] pointer-coarse:min-h-[44px] hover:bg-inset"
                style={{
                  border: "1px solid var(--color-border)",
                  borderRadius: "var(--radius-button)",
                }}
                data-testid={`actions-config-reset-cancel-${testIdSuffix}`}
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={onConfirm}
              className="sw-btn inline-flex items-center bg-err px-3 py-1 text-sm text-white pointer-coarse:min-h-[44px] hover:bg-[var(--err-solid)]"
              style={{ borderRadius: "var(--radius-button)" }}
              data-testid={`actions-config-reset-confirm-button-${testIdSuffix}`}
            >
              Reset
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
