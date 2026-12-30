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
  Loader2,
  Plus,
} from "lucide-react";

import { actionVisual } from "./createActionVisuals";
import type { ActionDefinition } from "../../lib/externalApi";
import { useDialogHandoff } from "../../hooks/useDialogHandoff";
import {
  CreateMenuSeparator,
  GuidedWizardSection,
  RegisterManuallyMenuItem,
} from "./CreateMenuIntentItems";
import { menuLayer } from "../../lib/menuLayer";

interface CreateMenuSplitButtonProps {
  actions: ActionDefinition[];
  /** Fired when primary OR a dropdown item is clicked. */
  onSelect: (action: ActionDefinition) => void;
  /** True while `useProjectActions` is loading. Disables the whole button. */
  isLoading?: boolean;
  /** A shortcut that moves into this menu when the tablet row is very tight. */
  plainOverflow?: ActionDefinition;
}

export function CreateMenuSplitButton({
  actions,
  onSelect,
  isLoading = false,
  plainOverflow,
}: CreateMenuSplitButtonProps) {
  const [open, setOpen] = useState(false);
  const handoff = useDialogHandoff();

  const primary = actions[0];
  const disabled = isLoading || !primary;
  // `||`, not `??` — an empty-string label (malformed .shipwright-webui/
  // actions.json) must not survive as an empty button.
  const primaryLabel = primary?.label || "New";

  return (
    <div
      className="btn-primary-split shadow-sm"
      data-testid="create-menu-split-button"
      data-plain-overflow={Boolean(plainOverflow) || undefined}
    >
      <button
        type="button"
        onClick={() => primary && onSelect(primary)}
        disabled={disabled || primary?.disabled}
        data-testid="create-menu-primary"
        aria-label={primaryLabel}
        className="bps-main"
      >
        {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
        <span className="fit-label">{primaryLabel}</span>
      </button>
      {/* modal={false}: a modal Radix menu hides the page with aria-hidden (hideOthers) while its focusable
          controls stay in the tab order, which axe reports as a serious aria-hidden-focus. The arrow keys then
          reach the list navigation behind the menu; isTypingContext() (hooks/useKeyboardMap.ts) fences them. */}
      <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            disabled={disabled}
            data-testid="create-menu-caret"
            aria-label="More create options"
            className="bps-caret"
          >
            <ChevronDown size={12} />
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal container={menuLayer()}>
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
            {(plainOverflow ? [...actions, plainOverflow] : actions).map((a) => {
              const v = actionVisual(a.id, a.campaign);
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
                  disabled={a.disabled}
                  className="data-[disabled]:cursor-default data-[disabled]:opacity-50 group flex cursor-pointer items-start gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] text-[var(--color-text)] outline-none focus:bg-[var(--color-muted-bg)] hover:bg-[var(--color-muted-bg)]"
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
                        className="mt-[2px] text-[12px] text-[var(--color-muted)] group-data-[highlighted]:text-[var(--color-text)]"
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
