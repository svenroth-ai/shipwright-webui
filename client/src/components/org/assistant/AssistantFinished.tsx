/*
 * AssistantFinished — "What it finished" on the assistant page
 * (assistant-sessions WU 14B, AS-9, mockup 07 marker 5): the last five
 * approved or rejected outputs, newest first, and "More…" opening a dialog
 * with all of those the page has. The server sends the newest 100 finished
 * outputs already sorted, with the total beside them (WU 14D); this component
 * only cuts the first five.
 */

import { useState } from "react";

import type { AssistantOutputView, AssistantPageView } from "../../../lib/assistantApi";
import { DialogHeader } from "../../common/DialogHeader";
import { FormDialog } from "../../common/FormDialog";
import { ModalScrollBody } from "../../common/ModalScrollBody";
import { useReturnFocus } from "../../common/useReturnFocus";
import { Sheet, SheetNote } from "./assistantBits";

export const FINISHED_ON_PAGE = 5;

function dateText(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year });
}

function OutputRow({ output }: { output: AssistantOutputView }) {
  const rejected = output.status === "rejected";
  return (
    <div className="org-row" data-testid="assistant-finished-row" data-output-id={output.id}>
      <span className="org-meta">{dateText(output.at)}</span>
      <span className={rejected ? "ax-state is-idle" : "ax-state is-ok"}>{output.status}</span>
      <span className="org-row-main" title={output.ref ?? undefined}>
        {output.name}
        {output.ref !== null && ` · ${output.ref}`}
        {rejected && output.reason !== null && ` · ${output.reason}`}
      </span>
    </div>
  );
}

/** Everything finished: a sheet from the bottom on a phone, the centred dialog wider. */
function FinishedDialog({ view, onClose }: { view: AssistantPageView; onClose: () => void }) {
  useReturnFocus();
  const title = `Everything ${view.name} finished (${view.finishedTotal})`;
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      testId="assistant-finished-dialog"
      title={title}
      subtitle="Newest first."
      ground="plain"
      className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[min(720px,94vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-card,12px)] bg-[var(--color-surface,#ffffff)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
      header={<DialogHeader title={title} description="Newest first." />}
    >
      <div className="org-sheet-body flex min-h-0 flex-1 flex-col">
        <ModalScrollBody className="max-h-full">
          {view.finished.map((output) => (
            <OutputRow key={output.id} output={output} />
          ))}
          {view.finishedTotal > view.finished.length && (
            <p className="org-row org-meta m-0" data-testid="assistant-finished-capped">
              Showing the newest {view.finished.length} of {view.finishedTotal}.
            </p>
          )}
        </ModalScrollBody>
      </div>
    </FormDialog>
  );
}

function FinishedMore({ view }: { view: AssistantPageView }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="org-row justify-end">
      <button type="button" data-testid="assistant-finished-more" aria-haspopup="dialog" aria-expanded={open} className="ax-btn2" onClick={(e) => {
        // Safari does not focus a clicked button; the dialog returns the focus to what had it.
        e.currentTarget.focus();
        setOpen(true);
      }}>
        More…
      </button>
      {open && <FinishedDialog view={view} onClose={() => setOpen(false)} />}
    </div>
  );
}

export function AssistantFinished({ view }: { view: AssistantPageView }) {
  const total = view.finishedTotal;
  const caption = total > FINISHED_ON_PAGE ? `last ${FINISHED_ON_PAGE} of ${total}` : undefined;

  return (
    <Sheet title="What it finished" caption={caption} testId="assistant-finished">
      {view.finishedError !== null ? (
        <SheetNote testId="assistant-finished-error">Couldn't read its outputs from Leadwright: {view.finishedError}</SheetNote>
      ) : total === 0 ? (
        <SheetNote testId="assistant-finished-empty">Nothing finished yet.</SheetNote>
      ) : (
        <>
          {view.finished.slice(0, FINISHED_ON_PAGE).map((output) => (
            <OutputRow key={output.id} output={output} />
          ))}
          {total > FINISHED_ON_PAGE && <FinishedMore view={view} />}
        </>
      )}
    </Sheet>
  );
}
