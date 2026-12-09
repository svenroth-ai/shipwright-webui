/*
 * Delete-task confirmation modal.
 *
 * Cards and the desktop header ask only when the task is `active`, `idle`
 * or `awaiting_external_start` (it might have a live CLI process attached)
 * and delete the others directly. The phone task menu asks for every state,
 * so the text names a running CLI only when there may be one.
 *
 * Copy mirrors the plan exactly: webui stops tracking; the user's
 * terminal session is unaffected.
 */

import * as Dialog from "@radix-ui/react-dialog";
import { Trash2 } from "lucide-react";

import { useInputMode } from "../../hooks/useWidthClass";
import { sessionStateLabel } from "../../lib/sessionStateLabel";
import type { ExternalTask } from "../../lib/externalApi";
import { ConfirmDialog } from "../common/ConfirmDialog";

/** States that may still have a live CLI process attached. */
const MAY_BE_RUNNING = new Set<ExternalTask["state"]>(["active", "idle", "awaiting_external_start"]);

/** The state alone is not enough: an assistant session or an open terminal outlives it. */
const mayBeRunning = (t: ExternalTask): boolean =>
  MAY_BE_RUNNING.has(t.state) || t.assistantWorkSession !== undefined || (t.liveSession === true && t.state !== "draft");

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: ExternalTask;
  onConfirm: () => void;
}

export function ConfirmDeleteDialog({ open, onOpenChange, task, onConfirm }: Props) {
  const touch = useInputMode() === "touch";
  const text = (
    <>
      <span className="font-medium">{task.title}</span>{" "}
      {mayBeRunning(task) ? (
        <>
          is currently{" "}
          {touch ? sessionStateLabel(task.state, true) : <span className="font-mono text-xs">{task.state}</span>}. The CLI may
          still be running in your terminal — webui stops tracking it, the terminal session
          continues.
        </>
      ) : (
        "will be removed from the board."
      )}{" "}
      Files on disk are not deleted; only the webui registry entry.
    </>
  );
  if (touch) {
    return (
      <ConfirmDialog
        open={open}
        title="Delete task?"
        text={text}
        keepLabel="Cancel"
        confirmLabel="Delete"
        confirmIcon={<Trash2 size={18} aria-hidden="true" />}
        onKeep={() => onOpenChange(false)}
        onConfirm={onConfirm}
        testId="confirm-delete"
        testIds={{ dialog: "confirm-delete-dialog", keep: "confirm-delete-cancel", confirm: "confirm-delete-confirm" }}
      />
    );
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-50 w-[440px] max-w-[min(95vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 p-4 shadow-xl"
          style={{
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            borderRadius: "var(--radius)",
            boxShadow: "var(--shadow-card-hover)",
          }}
          data-testid="confirm-delete-dialog"
        >
          <Dialog.Title className="text-base font-semibold text-[var(--color-text)]">
            Delete task?
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-[var(--color-text)]">
            {text}
          </Dialog.Description>
          <div className="sw-dialog-actions mt-4 flex justify-end gap-2">
            <Dialog.Close asChild>
              <button
                type="button"
                className="sw-btn bg-white px-3 py-1 text-sm text-[var(--color-text)] hover:bg-inset"
                style={{
                  border: "1px solid var(--color-border)",
                  borderRadius: "var(--radius-button)",
                }}
                data-testid="confirm-delete-cancel"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={onConfirm}
              className="sw-btn bg-err px-3 py-1 text-sm text-white hover:bg-[var(--err-solid)]"
              style={{ borderRadius: "var(--radius-button)" }}
              data-testid="confirm-delete-confirm"
            >
              Delete
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
