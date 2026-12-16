/*
 * FacetFilterMenu — the board's compact multi-select filter funnel, generalized.
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * The session-state funnel (BoardStatusFilter) was the only instance; the task
 * state and tag filters need the same shape, so the menu body lives here once.
 * An "All" row resets; one checkbox per option with its live count and a ✓ on
 * the active ones; preventDefault on each item keeps the menu open across
 * toggles; an accent dot on the trigger marks an active filter.
 *
 * `testIdPrefix` reproduces the long-standing session-state testids exactly
 * (`board-filter-menu-trigger|dot|…`, `…-all`, `…-item-<value>`), so a second
 * instance just uses another prefix.
 */
import type { ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";

import { taskStateHex, type TaskStateColor } from "../../lib/taskStates";
import { menuLayer } from "../../lib/menuLayer";
import { TOOLBAR_ICON_BUTTON } from "../common/toolbarStyles";

export interface FacetOption {
  value: string;
  label: string;
  /** Omitted where there is nothing to count (the lane filter). */
  count?: number;
  /** Optional palette dot (task states). */
  color?: TaskStateColor;
}

interface Props {
  title: string;
  icon: ReactNode;
  options: FacetOption[];
  active: ReadonlySet<string>;
  onToggle: (value: string) => void;
  onReset: () => void;
  testIdPrefix: string;
  /** Total shown on the "All" row. */
  total?: number;
  /** Text of the reset row. */
  allLabel?: string;
  /** Extra controls under the list (e.g. the tag any/all switch). */
  footer?: ReactNode;
  emptyHint?: string;
}

const itemCls =
  "flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[var(--color-text)] outline-none data-[highlighted]:bg-[var(--color-muted-bg)]";

export function FacetFilterMenu({
  title,
  icon,
  options,
  active,
  onToggle,
  onReset,
  testIdPrefix,
  total,
  allLabel = "All",
  footer,
  emptyHint,
}: Props) {
  const hasActive = active.size > 0;
  // an active filter names its value in the hover text: "Task state: Paused"
  const activeLabels = options.filter((o) => active.has(o.value)).map((o) => o.label);
  const tooltip = hasActive && activeLabels.length > 0 ? `${title}: ${activeLabels.join(", ")}` : undefined;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Filter by ${title.toLowerCase()}`}
          data-testid={`${testIdPrefix}-trigger`}
          data-active={hasActive || undefined}
          data-tooltip={tooltip}
          // pointer-coarse:min-h-[44px] — touch-target floor (height only; see
          // ViewToggle.tsx for the width-exemption rationale this shares).
          className={TOOLBAR_ICON_BUTTON}
        >
          {icon}
          {hasActive && (
            <span
              data-testid={`${testIdPrefix}-dot`}
              className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[var(--color-primary)]"
            />
          )}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={menuLayer()}>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          data-testid={testIdPrefix}
          className="z-50 max-h-[60vh] min-w-[200px] overflow-y-auto rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 text-sm shadow-[var(--shadow-card)]"
        >
          <DropdownMenu.Label className="px-2 py-1 text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--color-muted)]">
            {title}
          </DropdownMenu.Label>
          {/* "All" = clear the filter; ✓ marks it when nothing is selected. */}
          <DropdownMenu.Item onSelect={onReset} data-testid={`${testIdPrefix}-all`} className={itemCls}>
            <span className="flex h-4 w-4 items-center justify-center text-[var(--color-primary)]">
              {!hasActive && <Check size={13} />}
            </span>
            <span className="flex-1">{allLabel}</span>
            <span className="font-mono text-[12px] text-[var(--color-muted)]">{total}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-[var(--color-border)]" />
          {options.length === 0 && emptyHint && (
            <div className="px-2 py-1.5 text-xs text-[var(--color-muted)]">{emptyHint}</div>
          )}
          {options.map((opt) => (
            <DropdownMenu.CheckboxItem
              key={opt.value}
              checked={active.has(opt.value)}
              onCheckedChange={() => onToggle(opt.value)}
              onSelect={(e) => e.preventDefault()}
              data-testid={`${testIdPrefix}-item-${opt.value}`}
              className={itemCls}
            >
              <span className="flex h-4 w-4 items-center justify-center text-[var(--color-primary)]">
                <DropdownMenu.ItemIndicator>
                  <Check size={13} />
                </DropdownMenu.ItemIndicator>
              </span>
              {opt.color && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: taskStateHex(opt.color) }}
                  aria-hidden
                />
              )}
              <span className="flex-1 truncate">{opt.label}</span>
              <span className="font-mono text-[12px] text-[var(--color-muted)]">{opt.count}</span>
            </DropdownMenu.CheckboxItem>
          ))}
          {footer}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
