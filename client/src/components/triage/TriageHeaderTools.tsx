/*
 * TriageHeaderTools — the controls of the Triage title bar (project scope,
 * filter, grouping, sorting, density, and the "?" when the severity key does not
 * fit the pill line). Handed to <PageHead tools=…>. A phone has the project
 * picker as its title and one "View and filters" button instead (TriageViewSheet).
 */
import type { TriageViewState } from "../../hooks/useTriageViewState";
import { useWidthClass } from "../../hooks/useWidthClass";
import { DensityToggle } from "../command/DensityToggle";
import type { HeaderSearchApi } from "../shell/HeaderSearch";
import { ProjectFilterDropdown } from "../external/ProjectFilterDropdown";
import { TriageFilterMenu, type TriageFilterMenuProps } from "./TriageFilterMenu";
import { TriageLegendButton } from "./TriageLegendButton";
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
  /** The severity key does not fit on the pill line. */
  legendHidden?: boolean;
}

export function TriageHeaderTools({ view, facets, parkedCount, scopeId, onScopeChange, legendHidden }: Props) {
  const medium = useWidthClass() === "medium";
  return (
    <>
      <ProjectFilterDropdown showCounts={false} value={scopeId} onChange={onScopeChange} fluid={medium} />
      <TriageFilterMenu view={view} facets={facets} parkedCount={parkedCount} />
      <TriageGroupMenu groupBy={view.groupBy} onChange={view.setGroupBy} />
      <TriageSortMenu view={view} />
      <DensityToggle />
      {legendHidden && <TriageLegendButton />}
    </>
  );
}
