/*
 * Radix Dialog shell shared by every NewIssueModal body. Owns:
 *   - Dialog.Root + Portal + Overlay (ESC + backdrop close — Radix-builtin).
 *   - Header: 34x34 icon tile + title + subtitle + close button.
 *   - The form element (`<form onSubmit={…}>`) — body renders inside the
 *     scrollable middle.
 *   - Footer: Esc hint + Save-to-Backlog button + Launch button + error
 *     bar.
 *
 * Stays presentational — all state + handlers come from the hook via the
 * dispatcher. ModalShell is intentionally dumb so per-mode behavior can
 * drift in the body without touching shell layout.
 *
 * Step 3.5 review OpenAI #14 — footer is fully driven by hook-derived
 * `canSubmit` / `submitting` / `error` props. No shell-local logic
 * beyond presentation.
 */

import * as Dialog from "@radix-ui/react-dialog";
import { Bookmark, X } from "lucide-react";
import { useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";
import { TaskDictationPending } from "./TaskDictationPending";

import { ModalScrollBody } from "../../common/ModalScrollBody";
import { FormDialog } from "../../common/FormDialog";
import {
  modeHeading,
  modeIcon,
  modeSubheading,
  modeWidthClass,
} from "./palette";
import type { Mode, ModePalette, SubmitAction } from "./types";
import type { ActionDefinition } from "../../../lib/externalApi";

export interface ModalShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: Mode;
  action: ActionDefinition;
  palette: ModePalette;
  canSubmit: boolean;
  submitting: boolean;
  error: string | null;
  onSubmit: (ev: FormEvent, submitAction: SubmitAction) => void | Promise<void>;
  children: ReactNode;
  /** A change of a 2.0 project is started at once: there is no draft to save. */
  swChange?: boolean;
}

const SW_SUBHEADING = "A change of this Shipwright 2.0 project. Launch creates it and starts its run.";

export function ModalShell({
  open,
  onOpenChange,
  mode,
  action,
  palette,
  canSubmit,
  submitting,
  error,
  onSubmit,
  children,
  swChange = false,
}: ModalShellProps) {
  const widthClass = modeWidthClass(mode);
  const pendingFields = useRef(new Set<symbol>());
  const [dictationPending, setDictationPending] = useState(false);
  const submitInFlight = useRef(false);
  const [submitPending, setSubmitPending] = useState(false);
  const updatePending = useCallback((field: symbol, pending: boolean) => {
    if (pending) pendingFields.current.add(field); else pendingFields.current.delete(field);
    setDictationPending(pendingFields.current.size > 0);
  }, []);
  const canStart = () => !submitting && !submitInFlight.current;
  const submit = async (event: FormEvent, action: SubmitAction) => {
    if (pendingFields.current.size || !canSubmit || !canStart()) { event.preventDefault(); return; }
    submitInFlight.current = true;
    setSubmitPending(true);
    try { await onSubmit(event, action); }
    finally { submitInFlight.current = false; setSubmitPending(false); }
  };
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      testId={`new-issue-modal-${mode}`}
      title={modeHeading(mode, action)}
      subtitle={swChange ? SW_SUBHEADING : modeSubheading(mode, action)}
      // Sven 2026-07-17: white fields on a white sheet with near-invisible
      // borders → a beige sheet. Round 2: that beige was too YELLOW, so the
      // sheet is now --surface-form (#EDEAE7, the grey-beige from svenroth.ai).
      //
      // iterate-2026-09-12-mobile-triage-form-layout: `flex flex-col
      // max-h-[80dvh]` (position stays top-[10%]) caps the dialog's height so
      // the footer can never be pushed past the viewport. Header and footer are
      // `shrink-0`; the scroll-body wrapper is `min-h-0 flex-1` and absorbs
      // whatever height they don't use. (The phone gets FormDialog's sheet.)
      className={`kbd-dialog fixed left-1/2 top-[10%] z-50 flex max-h-[80dvh] flex-col ${widthClass} max-w-[min(95vw,var(--safe-w))] -translate-x-1/2 overflow-hidden rounded-[var(--radius-card,12px)] bg-[var(--surface-form,#edeae7)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]`}
      header={
        /* Header: icon tile + title/subtitle + close */
        <div className="flex shrink-0 items-center gap-3 border-b border-[var(--surface-form-divider,#c3b8ae)] px-5 py-4">
          <div
            data-testid="new-issue-header-icon"
            className="flex h-[34px] w-[34px] flex-shrink-0 items-center justify-center rounded-[8px]"
            style={{ background: palette.bg, color: palette.text }}
            aria-hidden
          >
            {modeIcon(mode)}
          </div>
          <div className="min-w-0 flex-1">
            <Dialog.Title
              className="text-[16px] font-bold tracking-tight text-[var(--color-text,#1a1a1a)]"
              style={{ letterSpacing: "-0.2px" }}
            >
              {modeHeading(mode, action)}
            </Dialog.Title>
            <Dialog.Description className="mt-0.5 text-[12px] leading-[1.4] text-[var(--body,#44403c)]">
              {swChange ? SW_SUBHEADING : modeSubheading(mode, action)}
            </Dialog.Description>
          </div>
          <Dialog.Close asChild>
            <button
              type="button"
              aria-label="Close"
              data-testid="new-issue-modal-close"
              className="rounded-[6px] p-1 text-[var(--body,#44403c)] hover:bg-[var(--surface-form-sunken-strong,#d9d3cc)] hover:text-[var(--ink,#1c1917)]"
            >
              <X size={14} />
            </button>
          </Dialog.Close>
        </div>
      }
    >
      <form
        onSubmit={(e) => void submit(e, "launch")}
        data-testid="new-issue-modal-form"
        className="flex min-h-0 flex-1 flex-col"
      >
        {/*
         * The bounded-scroll-container invariant (children keep their
         * natural height; the container scrolls) lives in ModalScrollBody —
         * see that file for why it is load-bearing. `[&>*]:shrink-0` used to
         * be typed inline here; it is now inherited, so no dialog can
         * silently omit it (iterate-2026-07-14-modal-scroll-body-invariant).
         *
         * Scope note that stays local: `[&>*]` is a child combinator, so it
         * covers DIRECT children only. AdvancedParamsFragment
         * (ParamSections.tsx) also carries overflow-hidden but nests inside
         * MoreOptionsDisclosure, so it is safe only while its own flex
         * parent stays height-unbounded.
         *
         * iterate-2026-09-12-mobile-triage-form-layout: this wrapper div
         * is the `min-h-0 flex-1` participant in the Dialog.Content flex
         * column (the form above it is too, so the allocation chain is
         * intact); ModalScrollBody's own className stays restricted to
         * height-budget and gap tokens only by its invariant, so
         * `max-h-full` (not a pixel budget) is what it receives here.
         * It ALSO needs `flex flex-col` on itself (found via real-browser
         * testing, not just class-fence review): a flex ITEM's flexed
         * main size is definite for measuring the item's OWN box, but a
         * plain `display:block` item does not extend that definiteness
         * to a percentage-sized descendant (`max-h-full` here) — only a
         * `display:flex`/`grid` container resolves a child's percentage
         * height against its own now-definite content box. Without this,
         * `max-h-full` computes against an effectively auto-height
         * parent (resolves to `none`) and the body grows to its full
         * content height instead of clamping — verified with a minimal
         * static-HTML repro before and after adding this class.
         */}
        <div className="flex min-h-0 flex-1 flex-col" data-testid="new-issue-modal-body-slot">
          <ModalScrollBody
            data-testid="new-issue-modal-body"
            className="max-h-full gap-4"
          >
            <TaskDictationPending.Provider value={{update:updatePending,submitting:submitting || submitPending,canStart}}>{children}</TaskDictationPending.Provider>

            {/* Helper-box — neutral in every mode (design check C2); the mode colour stays on the header icon. */}
            <div className="new-issue-note" data-testid="new-issue-note">
              {swChange ? (
                <div>
                  <strong className="font-semibold">Launch:</strong> Shipwright 2.0 creates the change in its own
                  working copy and runs it. This can take a minute; its task page then opens.
                </div>
              ) : (
              <div>
                <strong className="font-semibold">
                  Save to Backlog:
                </strong>{" "}
                task lands in the Backlog column as a draft — nothing
                spawns.
                <br />
                <strong className="font-semibold">
                  Launch:
                </strong>{" "}
                task moves to In&nbsp;Progress, TaskDetail opens, and the
                command runs automatically in the embedded terminal there.
              </div>
              )}
            </div>

            {error && (
              <div
                data-testid="new-issue-error"
                className="text-[12px] text-[var(--color-error,#DC2626)]"
              >
                {error}
              </div>
            )}
          </ModalScrollBody>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--surface-form-divider,#c3b8ae)] bg-[var(--surface-form-sunken,#e4dfda)] px-5 py-3">
          {dictationPending && <p role="status" className="basis-full text-[12px] text-[var(--body,#44403c)]">Finish or discard dictation before saving.</p>}
          <div
            className="flex-1 text-[12px] text-[var(--body,#44403c)]"
            data-testid="new-issue-footer-hint"
          >
            <kbd className="rounded-[3px] border border-[var(--surface-form-line,#847a75)] bg-white px-1.5 py-0.5 font-mono text-[12px]">
              Esc
            </kbd>{" "}
            to cancel
          </div>
          {!swChange && (
          <button
            type="button"
            data-testid="new-issue-save-btn"
            onClick={(e) => void submit(e, "save")}
            disabled={!canSubmit || dictationPending || submitPending}
            className="sw-btn inline-flex items-center gap-1.5 rounded-[var(--radius-button,8px)] border-[1.5px] border-[var(--surface-form-line,#847a75)] bg-white px-4 py-1.5 pointer-coarse:min-h-[44px] text-[13px] font-medium text-[var(--ink,#1c1917)] hover:bg-[var(--surface-form-sunken-strong,#d9d3cc)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Bookmark
              size={14}
              className="text-[var(--body,#44403c)]"
              strokeWidth={1.6}
            />
            Save to Backlog
          </button>
          )}
          <button
            type="submit"
            data-testid="new-issue-launch-btn"
            disabled={!canSubmit || dictationPending || submitPending}
            className="sw-btn inline-flex items-center gap-1.5 rounded-[var(--radius-button,8px)] bg-[var(--color-primary,#6b5e56)] px-4 py-1.5 pointer-coarse:min-h-[44px] text-[13px] font-semibold text-white hover:bg-[var(--color-primary-hover,#5a4f48)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Launch
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
