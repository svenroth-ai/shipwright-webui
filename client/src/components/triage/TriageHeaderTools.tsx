/*
 * TriageHeaderTools — the controls of the Triage title bar (project scope,
 * filter, grouping, sorting, density). Handed to <PageHead tools=…>.
 */
import type { TriageViewState } from "../../hooks/useTriageViewState";
import { DensityToggle } from "../command/DensityToggle";
import type { HeaderSearchApi } from "../shell/HeaderSearch";
import { ProjectFilterDropdown } from "../external/ProjectFilterDropdown";
import { TriageFilterMenu, type TriageFilterMenuProps } from "./TriageFilterMenu";
import { TriageGroupMenu, TriageSortMenu } from "./TriageViewMenus";

/** The Triage header search: title and detail, applied on every keystroke. */
export function triageSearch(value: string, onChange: (next: string) => void): HeaderSearchApi {
  return {
    value,
    onChange,
    label: "Search triage items",
    placeholder: "Search title and detail",
    testId: "triage-search",
    debounceMs: 0,
  };
}

interface Props extends Pick<TriageFilterMenuProps, "facets" | "parkedCount"> {
  view: TriageViewState;
  scopeId: string | null;
  onScopeChange: (projectId: string | null) => void;
}

export function TriageHeaderTools({ view, facets, parkedCount, scopeId, onScopeChange }: Props) {
  return (
    <>
      <ProjectFilterDropdown showCounts={false} value={scopeId} onChange={onScopeChange} />
      <TriageFilterMenu view={view} facets={facets} parkedCount={parkedCount} />
      <TriageGroupMenu groupBy={view.groupBy} onChange={view.setGroupBy} />
      <TriageSortMenu view={view} />
      <DensityToggle />
    </>
  );
}
