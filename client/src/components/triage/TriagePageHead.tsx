/*
 * TriagePageHead — the Triage title bar. A phone has the project picker as its
 * title and one "View and filters" button (FR-01.38); else the count and the
 * header tools.
 */
import { useTabletTools, useWidthClass } from "../../hooks/useWidthClass";
import { PageHead } from "../common/PageHead";
import { ProjectFilterDropdown } from "../external/ProjectFilterDropdown";
import type { TriageFilterMenuProps } from "./TriageFilterMenu";
import { TriageHeaderTools, triageSearch } from "./TriageHeaderTools";
import { TriageLegendButton } from "./TriageLegendButton";
import { TriageViewSheet } from "./TriageViewSheet";

interface Props extends TriageFilterMenuProps {
  /** null while the list is still loading: a dash, never a made-up 0. */
  openCount: number | null;
  scopeId: string | null;
  onScopeChange: (projectId: string | null) => void;
  search: string;
  onSearch: (next: string) => void;
  /** The severity key does not fit on the pill line. */
  legendHidden: boolean;
}

export function TriagePageHead({ openCount, scopeId, onScopeChange, search, onSearch, legendHidden, view, facets, parkedCount }: Props) {
  const phone = useWidthClass() === "compact";
  const tabletTools = useTabletTools();
  const count = <span data-testid="triage-header-count">({openCount ?? "–"})</span>;
  const viewProps = { view, facets, parkedCount };

  if (phone) {
    return (
      <PageHead
        testId="triage-header"
        leftClassName="chrome-dark-controls"
        left={
          <>
            <h1 className="sr-only">Triage {count}</h1>
            <ProjectFilterDropdown showCounts={false} value={scopeId} onChange={onScopeChange} fluid />
          </>
        }
        searchPlacement="start"
        actions={<TriageViewSheet {...viewProps} />}
        search={triageSearch(search, onSearch)}
      />
    );
  }
  return (
    <PageHead
      title="Triage"
      singleRow={tabletTools}
      small={count}
      testId="triage-header"
      toolsAlign="end"
      toolsClassName="chrome-dark-controls triage-tools"
      search={triageSearch(search, onSearch)}
      tools={tabletTools ? (
        <>
          <ProjectFilterDropdown showCounts={false} value={scopeId} onChange={onScopeChange} fluid />
          <TriageViewSheet {...viewProps} />
          {legendHidden && <TriageLegendButton />}
        </>
      ) : <TriageHeaderTools {...viewProps} scopeId={scopeId} onScopeChange={onScopeChange} legendHidden={legendHidden} />}
    />
  );
}
