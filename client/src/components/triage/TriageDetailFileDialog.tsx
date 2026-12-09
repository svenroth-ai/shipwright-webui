/*
 * TriageDetailFileDialog — the details while a referenced file is open: the wide
 * dialog with the file as a second column (iterate-2026-08-29-compliance-file-viewer).
 * Closing the file goes back to the panel or sheet; closing the dialog closes both.
 */
import { useRef, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { TriageFilePanel } from "./TriageFilePanel";

interface Props {
  projectId: string;
  path: string;
  /** The entry's title, the dialog's accessible name. */
  title: string;
  /** Test id of the row title that gets the focus when the details close. */
  returnFocus: string;
  returnWithin: string;
  onOpenChange: (open: boolean) => void;
  onCloseFile: () => void;
  /** The details themselves. */
  children: ReactNode;
}

export function TriageDetailFileDialog({ projectId, path, title, returnFocus, returnWithin, onOpenChange, onCloseFile, children }: Props) {
  // Set when only the file closes: the panel or sheet then takes the focus.
  const toDetails = useRef(false);
  return (
    <Dialog.Root open onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 backdrop-blur-[4px] z-40" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 kbd-dialog z-50 flex h-[85vh] w-[1440px] max-w-[min(95vw,var(--safe-w))] overflow-hidden bg-[var(--surface-form,#edeae7)] rounded-[var(--radius-card)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
          data-testid="triage-detail-modal"
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            if (toDetails.current) return;
            e.preventDefault();
            document.querySelector<HTMLElement>(`${returnWithin} [data-testid="${CSS.escape(returnFocus)}"]`)?.focus();
          }}
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          <div className="triage-detail-column hidden min-w-0 overflow-y-auto md:block md:w-[640px] md:shrink-0">
            <div className="detail-frame detail-frame--panel">
              <div className="detail-head">
                <h2 className="detail-heading">Finding</h2>
                <Dialog.Close className="detail-close" aria-label="Close">
                  <X size={18} aria-hidden="true" />
                </Dialog.Close>
              </div>
              {children}
            </div>
          </div>
          <TriageFilePanel
            projectId={projectId}
            path={path}
            onClose={() => {
              toDetails.current = true;
              onCloseFile();
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
