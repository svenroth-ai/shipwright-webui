/*
 * OrgViewerDialog — the shell of the Org page's reading dialogs (documents,
 * audit log, activity, waiting decisions): the centred dialog on a desktop or
 * tablet, the shared sheet from the bottom on a phone (FR-01.71). `children`
 * is one column that fills the dialog and scrolls inside.
 */
import type { ReactNode } from "react";

import { DialogHeader } from "../common/DialogHeader";
import { FormDialog } from "../common/FormDialog";

const BOX =
  "fixed left-1/2 top-1/2 z-50 flex -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-card,12px)] bg-[var(--color-surface,#ffffff)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  testId: string;
  closeTestId: string;
  title: string;
  /** The line under the sheet's title on a phone. */
  subtitle: string;
  icon?: ReactNode;
  /** The title is a file name. */
  mono?: boolean;
  leadwrightForm?: boolean;
  surfaceClassName?: string;
  /** Size of the centred dialog. */
  size?: string;
  children: ReactNode;
}

export function OrgViewerDialog({ open, onOpenChange, testId, closeTestId, title, subtitle, icon, mono, leadwrightForm, surfaceClassName, size = "h-[80vh] w-[min(900px,92vw,var(--safe-w))]", children }: Props) {
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      testId={testId}
      title={title}
      subtitle={subtitle}
      ground={leadwrightForm ? "leadwright" : "plain"}
      className={[BOX, size, surfaceClassName].filter(Boolean).join(" ")}
      sheetClassName={surfaceClassName}
      header={<DialogHeader title={title} description={subtitle} icon={icon} mono={mono} closeTestId={closeTestId} />}
    >
      <div className="org-sheet-body flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </FormDialog>
  );
}
