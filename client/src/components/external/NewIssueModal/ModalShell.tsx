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
import type { FormEvent, ReactNode } from "react";

import { ModalScrollBody } from "../../common/ModalScrollBody";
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
}

export function ModalShell({
  open,
  onOpenChange,
  mode,
  action,
  palette,
  canSubmit,
  error,
  onSubmit,
  children,
}: ModalShellProps) {
  const widthClass = modeWidthClass(mode);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          // Sven 2026-07-17: white fields on a white sheet with near-invisible
          // borders → a beige sheet. Round 2: that beige was too YELLOW, so the
          // sheet is now --surface-form (#EDEAE7, the grey-beige from svenroth.ai).
          //
          // iterate-2026-09-12-mobile-triage-form-layout: `flex flex-col
          // max-h-[80dvh]` added (position UNCHANGED — top-[10%] stays as-is,
          // mirrors CampaignLaunchDialog's own top-[10%]+max-h-[80vh]
          // convention). Without a height cap the dialog had no bound at all:
          // on phone the footer (Launch button) could be pushed past the
          // bottom of the viewport with no way to scroll it into view. Header
          // and footer below are `shrink-0`; the scroll-body wrapper is
          // `min-h-0 flex-1` so it — not a hardcoded pixel budget — absorbs
          // whatever height header+footer don't use.
          className={`kbd-dialog fixed left-1/2 top-[10%] z-50 flex max-h-[80dvh] flex-col ${widthClass} max-w-[min(95vw,var(--safe-w))] -translate-x-1/2 overflow-hidden rounded-[var(--radius-card,12px)] bg-[var(--surface-form,#edeae7)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]`}
          data-testid={`new-issue-modal-${mode}`}
        >
          {/* Header: icon tile + title/subtitle + close */}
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
                {modeSubheading(mode, action)}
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

          <form
            onSubmit={(e) => void onSubmit(e, "launch")}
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
                {children}

                {/* Helper-box — per-mode palette. */}
                <div
                  className="flex items-start gap-2 rounded-[var(--radius-button,8px)] px-3 py-2.5 text-[12px] leading-[1.55]"
                  style={{
                    background: palette.bg,
                    color: palette.text,
                    borderLeft: `3px solid ${palette.stripe}`,
                  }}
                >
                  <div>
                    <strong
                      className="font-semibold"
                      style={{ color: palette.textStrong }}
                    >
                      Save to Backlog:
                    </strong>{" "}
                    task lands in the Backlog column as a draft — nothing
                    spawns.
                    <br />
                    <strong
                      className="font-semibold"
                      style={{ color: palette.textStrong }}
                    >
                      Launch:
                    </strong>{" "}
                    task moves to In&nbsp;Progress, TaskDetail opens, and the
                    command runs automatically in the embedded terminal there.
                  </div>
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
              <div
                className="flex-1 text-[12px] text-[var(--body,#44403c)]"
                data-testid="new-issue-footer-hint"
              >
                <kbd className="rounded-[3px] border border-[var(--surface-form-line,#847a75)] bg-white px-1.5 py-0.5 font-mono text-[12px]">
                  Esc
                </kbd>{" "}
                to cancel
              </div>
              <button
                type="button"
                data-testid="new-issue-save-btn"
                onClick={(e) => void onSubmit(e, "save")}
                disabled={!canSubmit}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-button,8px)] border-[1.5px] border-[var(--surface-form-line,#847a75)] bg-white px-4 py-1.5 pointer-coarse:min-h-[44px] text-[13px] font-medium text-[var(--ink,#1c1917)] hover:bg-[var(--surface-form-sunken-strong,#d9d3cc)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Bookmark
                  size={14}
                  className="text-[var(--body,#44403c)]"
                  strokeWidth={1.6}
                />
                Save to Backlog
              </button>
              <button
                type="submit"
                data-testid="new-issue-launch-btn"
                disabled={!canSubmit}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-button,8px)] bg-[var(--color-primary,#6b5e56)] px-4 py-1.5 pointer-coarse:min-h-[44px] text-[13px] font-semibold text-white hover:bg-[var(--color-primary-hover,#5a4f48)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                Launch
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
