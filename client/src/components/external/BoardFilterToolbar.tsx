/*
 * BoardFilterToolbar — every board filter control, in one place.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * Extracted from TaskBoardPage (which sits at its bloat ceiling) when the board
 * grew three new axes. Order, left → right:
 *   search · session state (technical) · task state (yours) · tags ·
 *   lead tags / waiting-on-PO (org-chart gated) · claimed.
 * All state lives in `useBoardFilters`; this component only renders it.
 */
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Flag, Tag } from "lucide-react";

import type { useBoardFilters } from "../../hooks/useBoardFilters";
import { useTaskStates } from "../../hooks/useTaskStates";
import { NO_TASK_STATE, type TagMode } from "../../lib/boardFilterModel";
import { resolveTaskState, selectableTaskStates } from "../../lib/taskStates";
import { BoardSearchInput } from "./BoardSearchInput";
import { StatusFilterMenu } from "./BoardStatusFilter";
import { ClaimFilterToggle } from "./ClaimFilterToggle";
import { FacetFilterMenu, type FacetOption } from "./FacetFilterMenu";
import { LeadTagFilterToolbarGroup } from "./LeadTagFilter";

type Filters = ReturnType<typeof useBoardFilters>;

const modeCls =
  "flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[var(--color-text)] outline-none data-[highlighted]:bg-[var(--color-muted-bg)]";

export function BoardFilterToolbar({ filters: f }: { filters: Filters }) {
  const { data: taskStates } = useTaskStates();

  // Pickable states first (list order), then "none", then ids still on tasks but removed from Settings.
  const known = new Set<string>();
  const stateOptions: FacetOption[] = selectableTaskStates(taskStates).map((s) => {
    known.add(s.id);
    return { value: s.id, label: s.label, count: f.taskStateCounts.get(s.id) ?? 0, color: s.color };
  });
  stateOptions.push({ value: NO_TASK_STATE, label: "No task state", count: f.taskStateCounts.get(NO_TASK_STATE) ?? 0 });
  for (const [id, count] of f.taskStateCounts) {
    if (id === NO_TASK_STATE || known.has(id)) continue;
    const r = resolveTaskState(id, taskStates);
    stateOptions.push({ value: id, label: r ? `${r.label}${r.unknown ? " (removed)" : ""}` : id, count, color: r?.color });
  }
  const stateTotal = [...f.taskStateCounts.values()].reduce((n, c) => n + c, 0);

  const tagOptions: FacetOption[] = f.tagCounts.map((t) => ({ value: t.tag, label: t.tag, count: t.count }));

  return (
    <>
      <BoardSearchInput value={f.search} onChange={f.setSearch} />
      {/* SESSION state — technical, derived from the Claude session. */}
      <StatusFilterMenu
        counts={f.statusCounts}
        active={f.statusFilter}
        onToggle={f.toggleStatus}
        onReset={f.clearStatusFilter}
      />
      {/* TASK state — the user's own list (Settings → Task states). */}
      <FacetFilterMenu
        title="Task state"
        icon={<Flag size={15} />}
        testIdPrefix="board-task-state-filter"
        options={stateOptions}
        total={stateTotal}
        active={f.taskStateFilter}
        onToggle={f.toggleTaskState}
        onReset={f.clearTaskStateFilter}
      />
      <FacetFilterMenu
        title="Tags"
        icon={<Tag size={15} />}
        testIdPrefix="board-tag-filter"
        options={tagOptions}
        total={stateTotal}
        active={f.tagFilter}
        onToggle={f.toggleTag}
        onReset={f.clearTagFilter}
        emptyHint="No tags yet — add some in a task's Edit dialog."
        footer={
          tagOptions.length > 0 && (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-[var(--color-border)]" />
              <DropdownMenu.RadioGroup value={f.tagMode} onValueChange={(v) => f.setTagMode(v as TagMode)}>
                <DropdownMenu.RadioItem
                  value="any"
                  onSelect={(e) => e.preventDefault()}
                  className={modeCls}
                  data-testid="board-tag-filter-mode-any"
                >
                  <DropdownMenu.ItemIndicator>•</DropdownMenu.ItemIndicator>
                  <span className="pl-1">Any of the selected</span>
                </DropdownMenu.RadioItem>
                <DropdownMenu.RadioItem
                  value="all"
                  onSelect={(e) => e.preventDefault()}
                  className={modeCls}
                  data-testid="board-tag-filter-mode-all"
                >
                  <DropdownMenu.ItemIndicator>•</DropdownMenu.ItemIndicator>
                  <span className="pl-1">All of the selected</span>
                </DropdownMenu.RadioItem>
              </DropdownMenu.RadioGroup>
            </>
          )
        }
      />
      {/* FR-04.11 (V3) — Bot dropdown (3 lead-tag prefixes) + BellDot "waiting on PO"
          shortcut. Gated on org-chart presence — no leads, nothing to filter by. */}
      <LeadTagFilterToolbarGroup
        counts={f.leadTagCounts}
        total={f.leadTagTotal}
        active={f.leadTagFilter}
        onToggle={f.toggleLeadTag}
        onReset={f.clearLeadTagFilter}
      />
      {/* FR-04.22 — independent claim axis (never a 5th ExternalTaskState). */}
      <ClaimFilterToggle active={f.claimFilter} onToggle={f.toggleClaim} />
    </>
  );
}
