/*
 * `+ New ▾` split-button (iterate 3 section 03 / FR-03.10..14; restyled in
 * remediation Phase B1 against `webui/designs/screens/kanban-with-projects.html`
 * lines 270–376).
 *
 * Layout:
 *   [   + <primary>   ][▾]
 *     └─ primary fires `actions[0]`   └─ caret opens the Radix DropdownMenu
 *
 * Phase B1 restyle:
 *   - Primary bg = --color-primary, caret bg = --color-primary-hover
 *     (visually distinct caret per mockup .new-split-caret).
 *   - Dropdown items: 28×28 rounded icon tile (amber/purple/emerald per
 *     action id) + label (500) + kbd shortcut (mono badge). Icon palette
 *     is data-driven off the action id, not the `kind`, so the visual slot
 *     matches the design without widening the ActionDefinition type.
 *
 * Iterate 3.7d-b1 (2026-04-22):
 *   - Re-introduced the per-item descriptive subtitle under the primary
 *     label (matches mockup lines 926–950 — "Standalone task", "Full SDLC",
 *     "Lightweight change"). dropdown widens back to 280px.
 *   - Removed the `i`-shortcut Tooltip from the caret — Sven's UAT feedback
 *     was that keyboard-shortcut tooltips on the caret are noise. The
 *     shortcut still works globally (hooked up in TaskBoardPage).
 *   - Subtitle text is purely descriptive — NOT wired to any shortcut.
 *
 * Iterate 3.7e-b1 (2026-04-22):
 *   - Dropdown tightened to a hard min/max width of 280 px. Subtitles now
 *     wrap onto 2 lines (`white-space: normal; line-height: 1.3`) instead
 *     of truncating — the subtitle copy is the semantic distinguisher
 *     between "new task / pipeline / iterate" and shouldn't be hidden.
 *   - Shortcut kbd badges removed from the dropdown per plan — the global
 *     `i`-shortcut for New Iterate still works, it just isn't advertised
 *     in the menu noise anymore.
 *
 * Regression guard: NO `c` / `Shift+C` binding. Tests assert the absence.
 */

import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ChevronDown,
  CheckSquare,
  Loader2,
  Plus,
  RotateCw,
  Workflow,
} from "lucide-react";

import type { ActionDefinition } from "../../lib/externalApi";
import { useDialogHandoff } from "../../hooks/useDialogHandoff";
import { useWidthClass } from "../../hooks/useWidthClass";
import {
  CreateMenuSeparator,
  GuidedWizardSection,
  RegisterManuallyMenuItem,
} from "./CreateMenuIntentItems";

interface CreateMenuSplitButtonProps {
  actions: ActionDefinition[];
  /** Fired when primary OR a dropdown item is clicked. */
  onSelect: (action: ActionDefinition) => void;
  /** True while `useProjectActions` is loading. Disables the whole button. */
  isLoading?: boolean;
}

interface ActionVisual {
  bg: string;
  fg: string;
  icon: React.ComponentType<{ size?: number }>;
  subtitle: string;
}

// Per-action visual slot — amber/purple/emerald tiles per mockup
// .new-option-icon.{task,pipeline,iterate} (lines 345–347).
//
// Subtitle copy locked per kanban-with-projects.html mockup lines 926-950:
//   - new-task:     "Standalone task — no pipeline, no copy-command."
//   - new-pipeline: "Full SDLC from brief to deploy."
//   - new-iterate:  "Lightweight change on a finished project."
// We trimmed the mockup's code-literal hints ("Generates claude /shipwright-run …")
// since those leak implementation into a UI tooltip. The trimmed forms still
// carry the same semantic distinctions (standalone vs. pipeline vs. iterate).
const ACTION_VISUALS: Record<string, ActionVisual> = {
  "new-task": {
    bg: "#FEF3C7", // amber-100
    fg: "#92400E", // amber-800 ≈ --color-warning-text
    icon: CheckSquare,
    subtitle: "Quick ad-hoc session — no pipeline, no copy-command.",
  },
  "new-pipeline": {
    bg: "#F3E8FF", // purple-100 ≈ --color-purple-bg
    fg: "#6B21A8", // purple-800 ≈ --color-purple-text
    icon: Workflow,
    subtitle: "Full SDLC from brief to deploy.",
  },
  "new-iterate": {
    bg: "#D1FAE5", // emerald-100 ≈ --color-success-bg
    fg: "#065F46", // emerald-800 ≈ --color-success-text
    icon: RotateCw,
    subtitle: "Change after the initial pipeline.",
  },
  // iterate/multi-session-run-orchestrator-v2 — synthetic entry injected
  // by TaskBoardPage when the active project's run-config has a ready
  // phase_task. Routed to ContinuePipelineModal (NOT NewIssueModal).
  "continue-pipeline": {
    bg: "#dbeafe", // blue-100
    fg: "#1e40af", // blue-800
    icon: RotateCw,
    subtitle: "Resume the next phase of an in-progress pipeline.",
  },
};

const DEFAULT_VISUAL: ActionVisual = {
  bg: "var(--color-muted-bg)",
  fg: "var(--color-muted)",
  icon: Plus,
  subtitle: "",
};

export function CreateMenuSplitButton({
  actions,
  onSelect,
  isLoading = false,
}: CreateMenuSplitButtonProps) {
  const [open, setOpen] = useState(false);
  const handoff = useDialogHandoff();
  // Icon-only on phone (iterate-2026-09-09-phone-touch-targets-plus-cta):
  // the single-project-scope equivalent of ProjectCreatePhoneMenu's reversal —
  // "New — choose a project" and this primary half both used to carry a full
  // label; both now drop it on phone in favour of a square touch target, and
  // both must move together (Sven flagged fixing one and not the other).
  const iconOnly = useWidthClass() === "compact";

  const primary = actions[0];
  const disabled = isLoading || !primary;
  // `||`, not `??` — an empty-string label (malformed .shipwright-webui/
  // actions.json) must not survive to become an empty, nameless aria-label
  // on phone (iterate-2026-09-09-phone-touch-targets-plus-cta doubt-review).
  const primaryLabel = primary?.label || "New";

  return (
    <div
      className="btn-primary-split shadow-sm"
      data-testid="create-menu-split-button"
    >
      <button
        type="button"
        onClick={() => primary && onSelect(primary)}
        disabled={disabled}
        data-testid="create-menu-primary"
        // The visible label is the accessible name on desktop (native text
        // content); icon-only on phone needs an explicit aria-label since
        // that text disappears — same pattern as ResumeCTA's iconOnly branch.
        aria-label={primaryLabel}
        className={`bps-main${iconOnly ? " bps-main--icon-only" : ""}`}
      >
        {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
        {!iconOnly && <span className="fit-label">{primaryLabel}</span>}
      </button>
      <DropdownMenu.Root open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            disabled={disabled}
            data-testid="create-menu-caret"
            aria-label="More create options"
            className={`bps-caret${iconOnly ? " bps-caret--touch" : ""}`}
          >
            <ChevronDown size={12} />
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            onCloseAutoFocus={handoff.onCloseAutoFocus}
            // Iterate 3.7e-b1: min + max pinned to 280 px so subtitles
            // wrap onto two lines instead of expanding the menu. Mockup
            // reference: 10-kanban-board.html new-dropdown (~280 px).
            className="z-50 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--shadow-card)]"
            style={{ minWidth: "280px", maxWidth: "280px" }}
            data-testid="create-menu-dropdown"
          >
            {/* The guided Intent Wizard is the recommended front door
                (iterate-2026-07-23-intent-launcher-front-door). It leads; the
                direct pipeline/task/iterate actions follow; register-manually is
                the escape hatch. */}
            <GuidedWizardSection />
            {actions.map((a) => {
              const v = ACTION_VISUALS[a.id] ?? DEFAULT_VISUAL;
              const Icon = v.icon;
              // Subtitle: prefer the mockup-locked copy; fall back to whatever
              // the server-provided action description is (keeps custom
              // .shipwright-webui/actions.json configurations usable).
              const subtitle = v.subtitle || a.description || "";
              return (
                <DropdownMenu.Item
                  key={a.id}
                  data-testid={`create-menu-item-${a.id}`}
                  onSelect={() => handoff.later(() => onSelect(a))}
                  className="flex cursor-pointer items-start gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-[var(--color-text)] outline-none focus:bg-[var(--color-muted-bg)] hover:bg-[var(--color-muted-bg)]"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[1px] flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px]"
                    style={{ background: v.bg, color: v.fg }}
                  >
                    <Icon size={14} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span
                      className="text-[13px] font-medium leading-tight text-[var(--color-text)]"
                      data-testid={`create-menu-item-label-${a.id}`}
                    >
                      {a.label}
                    </span>
                    {subtitle && (
                      <span
                        className="mt-[2px] text-[12px] text-[var(--color-muted)]"
                        style={{ whiteSpace: "normal", lineHeight: 1.3 }}
                        data-testid={`create-menu-item-subtitle-${a.id}`}
                      >
                        {subtitle}
                      </span>
                    )}
                  </span>
                </DropdownMenu.Item>
              );
            })}
            <CreateMenuSeparator />
            <RegisterManuallyMenuItem />
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
