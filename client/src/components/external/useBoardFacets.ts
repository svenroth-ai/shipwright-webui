/*
 * The option lists of the board's multi-select filters, built once for the
 * title-bar menus (BoardFilterToolbar) and the phone filter sheet
 * (BoardFilterSheet), so both offer the same filters.
 */
import type { useBoardFilters } from "../../hooks/useBoardFilters";
import { useTaskStates } from "../../hooks/useTaskStates";
import { NO_TASK_STATE } from "../../lib/boardFilterModel";
import { resolveTaskState, selectableTaskStates } from "../../lib/taskStates";
import type { FacetOption } from "./FacetFilterMenu";

type Filters = ReturnType<typeof useBoardFilters>;

export function useBoardFacets(f: Filters) {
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

  return { stateOptions, stateTotal, tagOptions };
}
