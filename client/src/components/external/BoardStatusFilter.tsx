/*
 * Board SESSION-state filter — the per-state task filter on the Task Board.
 *
 * "Session state" is the technical, code-derived state of a task's Claude
 * session (draft / active / idle / …). The user's own content-level states
 * (Paused, Under review, …) are a SEPARATE filter — see BoardFilterToolbar.
 * Relabelled from "status" in iterate-2026-12-02-board-task-state-search-
 * triage-perf (GitHub #660); the testids are unchanged.
 *
 * <StatusFilterMenu> is the SOLE presentation on EVERY viewport (the compact
 * filter-icon funnel from the prototype `Spec/prototype/screens/board.js`
 * `filterBtn()` / `__filterMenu`): an "All" row (resets) + one multi-select
 * checkbox per ExternalTaskState with its live count. The menu body is the
 * shared <FacetFilterMenu>; this file only supplies the 7 session states.
 *
 * on-photo-legibility fix (2026-07-17): the old top-left <StatusPillRow> chip
 * strip rode bare on the deck-golden photo and is RETIRED in favour of this
 * funnel, which lives in the taupe PageHead (`.chrome-dark-controls` flips it
 * light) on all widths.
 *
 * The multi-select Set lives in useBoardFilters and is passed in.
 */
import { Filter } from "lucide-react";

import type { ExternalTaskState } from "../../lib/externalApi";
import { FacetFilterMenu } from "./FacetFilterMenu";

export interface StatusFilterOption {
  value: ExternalTaskState;
  label: string;
}

/** Order locked to the 7 valid ExternalTaskState values; labels lowercased
 *  to match our existing StatePill vocabulary. */
export const STATUS_FILTER_OPTIONS: StatusFilterOption[] = [
  { value: "draft", label: "draft" },
  { value: "awaiting_external_start", label: "awaiting" },
  { value: "active", label: "active" },
  { value: "idle", label: "idle" },
  { value: "done", label: "done" },
  { value: "launch_failed", label: "launch-failed" },
  { value: "jsonl_missing", label: "jsonl-missing" },
];

interface BoardStatusFilterProps {
  counts: Record<ExternalTaskState, number>;
  active: Set<ExternalTaskState>;
  onToggle: (value: ExternalTaskState) => void;
  onReset: () => void;
}

export function StatusFilterMenu({ counts, active, onToggle, onReset }: BoardStatusFilterProps) {
  return (
    <FacetFilterMenu
      title="Session state"
      icon={<Filter size={15} />}
      testIdPrefix="board-filter-menu"
      options={STATUS_FILTER_OPTIONS.map((o) => ({ value: o.value, label: o.label, count: counts[o.value] ?? 0 }))}
      total={STATUS_FILTER_OPTIONS.reduce((n, o) => n + (counts[o.value] ?? 0), 0)}
      active={active}
      onToggle={(v) => onToggle(v as ExternalTaskState)}
      onReset={onReset}
    />
  );
}
