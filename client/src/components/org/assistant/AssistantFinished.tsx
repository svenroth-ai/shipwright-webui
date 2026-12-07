/*
 * AssistantFinished — "What it finished" on the assistant page
 * (assistant-sessions WU 14B, AS-9, mockup 07 marker 5): the last five
 * approved or rejected outputs, newest first, and "More…" opening a dialog
 * with all of those the page has. The server sends the newest 100 finished
 * outputs already sorted, with the total beside them (WU 14D); this component
 * only cuts the first five.
 */

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import type { AssistantOutputView, AssistantPageView } from "../../../lib/assistantApi";
import { ModalScrollBody } from "../../common/ModalScrollBody";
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
    <div className="logentry" data-testid="assistant-finished-row" data-output-id={output.id}>
      <span className="le-date">{dateText(output.at)}</span>
      <span className="le-badge" data-intent={rejected ? undefined : "feature"}>
        {output.status}
      </span>
      <span className="le-title" title={output.ref ?? undefined}>
        {output.name}
        {output.ref !== null && ` · ${output.ref}`}
        {rejected && output.reason !== null && ` · ${output.reason}`}
      </span>
    </div>
  );
}

/** "More…" and its dialog: the button is the Radix trigger, so closing returns focus to it. */
function FinishedMore({ view }: { view: AssistantPageView }) {
  return (
    <Dialog.Root>
      <div className="flex justify-end px-4 py-2.5">
        <Dialog.Trigger asChild>
          <button
            type="button"
            data-testid="assistant-finished-more"
            className="rounded-[var(--radius-button,8px)] border border-[var(--line)] px-3 py-1 text-[12.5px] text-[var(--ink)] hover:bg-[var(--inset)] pointer-coarse:min-h-[44px]"
          >
            More…
          </button>
        </Dialog.Trigger>
      </div>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          data-testid="assistant-finished-dialog"
          className="ships-log fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[min(720px,94vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-card,12px)] bg-[var(--color-surface,#ffffff)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
          style={{ display: "flex", height: "auto" }}
        >
          <div className="flex items-center gap-2 border-b border-[var(--color-border,#e0dbd4)] px-4 py-3">
            <Dialog.Title className="min-w-0 flex-1 text-[14px] font-semibold text-[var(--color-text,#1a1a1a)]">
              Everything {view.name} finished ({view.finishedTotal})
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="rounded-[6px] p-1 text-[var(--color-muted,#6b7280)] hover:bg-[var(--color-muted-bg,#ede8e1)] pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]"
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <ModalScrollBody className="max-h-full">
              {view.finished.map((output) => (
                <OutputRow key={output.id} output={output} />
              ))}
              {view.finishedTotal > view.finished.length && (
                <p className="m-0 px-4 py-3 text-[12px] text-[var(--muted)]" data-testid="assistant-finished-capped">
                  Showing the newest {view.finished.length} of {view.finishedTotal}.
                </p>
              )}
            </ModalScrollBody>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
