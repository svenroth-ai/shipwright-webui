/*
 * InstallAppSheet — "Install as app" on iPhone and iPad, where the browser has no install prompt: the Share,
 * "Add to Home Screen" steps (FR-01.38, unit pwa). A bottom sheet on a phone, the centred dialog every other form
 * uses on a tablet and desktop (FormDialog).
 */
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { FormDialog } from "./FormDialog";
import { InstallSteps } from "./InstallSteps";
import "../../styles/project-dialogs.css";

const TITLE = "Install as app";

export function InstallAppSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      testId="install-sheet"
      title={TITLE}
      subtitle=""
      ground="plain"
      fit
      describedBy="install-app-intro"
      className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-48px)] w-full max-w-[min(560px,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[var(--radius-card)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]"
      header={
        <div className="ps-head">
          <Dialog.Title className="ps-title">{TITLE}</Dialog.Title>
          <Dialog.Close asChild>
            <button type="button" className="ps-close" aria-label="Close">
              <X size={18} aria-hidden="true" />
            </button>
          </Dialog.Close>
        </div>
      }
    >
      <div className="ps-form">
        <div className="ps-body install-sheet-body">
          <p className="install-intro" id="install-app-intro">
            Open the Share menu and choose Add to Home Screen. The app then opens full screen like a native one.
          </p>
          <InstallSteps />
        </div>
        <div className="ps-foot">
          <button type="button" className="btn-primary install-sheet-done" onClick={() => onOpenChange(false)}>
            Got it
          </button>
        </div>
      </div>
    </FormDialog>
  );
}
