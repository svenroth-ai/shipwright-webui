/*
 * AuditTimelineModal — cross-lead activity view (iterate-2026-09-06-
 * org-audit-timeline). Answers "what did one or more leads do overnight"
 * in ONE view instead of opening `AuditLogModal` per lead and merging raw
 * JSON by eye.
 *
 * Stateless merge over the EXISTING, unmodified per-lead route — see
 * `lib/auditTimelineMerge.ts` for the full pagination-trap decision
 * history. No new server surface, no persisted cursor: every render
 * re-fetches each selected lead's newest `windowSize` entries fresh, so a
 * concurrent daemon append (the PO's actual overnight scenario) can never
 * desync a stored cursor, because there isn't one. Filter bar and row list
 * are split into sibling files purely to stay under the 300-line
 * guideline — this file owns state + the fetch/merge wiring only.
 */

import { useState } from "react";
import { Filter } from "lucide-react";
import { SegmentedControl } from "../common/SegmentedControl";
import { Link } from "react-router-dom";

import { useQueries } from "@tanstack/react-query";

import { fetchLeadAuditLog, type AuditLogPage } from "../../lib/orgApi";
import {
  mergeAuditTimelineEntries,
  hasMoreToLoad,
  isAtWindowCeiling,
  computeLastNightWindow,
  DEFAULT_WINDOW,
  MAX_WINDOW,
} from "../../lib/auditTimelineMerge";
import { AuditTimelineFilterBar, type AuditTimelineLeadOption } from "./AuditTimelineFilterBar";
import { AuditTimelineRowList } from "./AuditTimelineRowList";
import { OrgViewerDialog } from "./OrgViewerDialog";

export type { AuditTimelineLeadOption } from "./AuditTimelineFilterBar";

const WINDOW_GROWTH = 50;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leads: AuditTimelineLeadOption[];
  inline?: boolean;
}

function todayWindow() {
  const now = new Date();
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return { sinceMs: since.getTime(), untilMs: new Date(since.getFullYear(), since.getMonth(), since.getDate()+1).getTime()-1 };
}

export function AuditTimelineModal({ open, onOpenChange, leads, inline = false }: Props) {
  const allLeadIds = leads.map((l) => l.leadId);
  const [selectedLeads, setSelectedLeads] = useState<string[]>([]);
  const [selectedKinds, setSelectedKinds] = useState<string[]>([]);
  const [timeWindow, setTimeWindow] = useState<{ sinceMs?: number; untilMs?: number }>(()=>inline ? todayWindow() : {});
  const [timeWindowSource, setTimeWindowSource] = useState<"last-night" | "manual" | "today" | null>(inline ? "today" : null);
  const [windowSize, setWindowSize] = useState(inline ? MAX_WINDOW : DEFAULT_WINDOW);

  const activeLeadIds = selectedLeads.length > 0 ? selectedLeads : allLeadIds;
  const hasTimeWindow = timeWindow.sinceMs !== undefined || timeWindow.untilMs !== undefined;

  const queries = useQueries({
    queries: activeLeadIds.map((leadId) => ({
      queryKey: ["org", "audit-timeline", leadId, windowSize],
      queryFn: () => fetchLeadAuditLog(leadId, { before: 0, limit: windowSize }),
      enabled: open,
      retry: false,
      placeholderData: (prev: AuditLogPage | undefined) => prev,
    })),
  });

  const perLeadPages: Record<string, AuditLogPage | undefined> = {};
  activeLeadIds.forEach((leadId, i) => {
    if (queries[i]?.data) perLeadPages[leadId] = queries[i].data;
  });

  const isLoading = open && queries.some((q) => q.isLoading);
  // `placeholderData: prev => prev` (added to stop Load-More/window-growth
  // flicker) means `perLeadPages` can be showing a stale, smaller window
  // while a bigger one fetches — `hasMoreToLoad`/`isAtWindowCeiling` would
  // then be computed against the OLD page vs. the NEW target windowSize and
  // silently under-report, making the Load-more control vanish with no
  // feedback mid-fetch (doubt-review finding). Surface that state instead.
  const isWindowLoading = open && queries.some((q) => q.isFetching);
  const leadName = (leadId: string) => leads.find((l) => l.leadId === leadId)?.name ?? leadId;
  const failedLeadNames = activeLeadIds.filter((_, i) => queries[i]?.isError).map(leadName);

  const filters = {
    leadIds: selectedLeads.length > 0 ? selectedLeads : undefined,
    eventTypes: selectedKinds.length > 0 ? selectedKinds : undefined,
    sinceMs: timeWindow.sinceMs,
    untilMs: timeWindow.untilMs,
  };
  const rows = mergeAuditTimelineEntries(perLeadPages, filters, windowSize);

  function resetWindowFor(nextHasTimeWindow: boolean) {
    setWindowSize(nextHasTimeWindow ? MAX_WINDOW : DEFAULT_WINDOW);
  }

  function toggleLead(leadId: string) {
    setSelectedLeads((prev) =>
      prev.includes(leadId) ? prev.filter((id) => id !== leadId) : [...prev, leadId],
    );
    resetWindowFor(hasTimeWindow);
  }

  function toggleKind(kind: string) {
    setSelectedKinds((prev) => (prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]));
    resetWindowFor(hasTimeWindow);
  }

  function applyLastNight() {
    setTimeWindow(computeLastNightWindow(new Date()));
    setTimeWindowSource("last-night");
    resetWindowFor(true);
  }

  function applyRange(sinceMs: number, untilMs: number) {
    setTimeWindow({ sinceMs, untilMs });
    setTimeWindowSource("manual");
    resetWindowFor(true);
  }

  function clearTimeWindow() {
    setTimeWindow({});
    setTimeWindowSource(null);
    resetWindowFor(false);
  }

  function resetAll() {
    setSelectedLeads([]);
    setSelectedKinds([]);
    setTimeWindow({});
    setTimeWindowSource(null);
    setWindowSize(DEFAULT_WINDOW);
  }

  const filterBar = <AuditTimelineFilterBar
    leads={leads}
    selectedLeads={selectedLeads}
    selectedKinds={selectedKinds}
    hasTimeWindow={hasTimeWindow}
    activeTimeWindowSource={timeWindowSource === "today" ? null : timeWindowSource}
    onToggleLead={toggleLead}
    onToggleKind={toggleKind}
    onApplyLastNight={applyLastNight}
    onApplyRange={applyRange}
    onClearTimeWindow={clearTimeWindow}
  />;
  const rowList = <AuditTimelineRowList
    rows={rows}
    isLoading={isLoading}
    isWindowLoading={isWindowLoading}
    failedLeadNames={failedLeadNames}
    leadName={leadName}
    hasMore={hasMoreToLoad(perLeadPages, filters, windowSize)}
    atCeiling={isAtWindowCeiling(perLeadPages, filters, windowSize)}
    onLoadMore={() => setWindowSize(w=>Math.min(MAX_WINDOW,w+WINDOW_GROWTH))}
    studio={inline}
  />;
  if (inline) return <section className="org-studio-activity" data-testid="org-audit-timeline-inline" aria-label="Organization activity">
    <header className="org-studio-activity-head">
      <h2>Team activity</h2>
      <details className="org-studio-filters"><summary className="btn-outline" data-testid="org-activity-button"><Filter size={16} aria-hidden="true"/> Filters</summary>{filterBar}</details>
      <SegmentedControl label="Activity period" value={timeWindowSource === "last-night" ? "last-night" : timeWindowSource === "today" ? "today" : "all"}
        onChange={value=>{
          if(value==="last-night") applyLastNight();
          else if(value==="today") {setTimeWindow(todayWindow());setTimeWindowSource("today");resetWindowFor(true);}
          else clearTimeWindow();
        }} options={[{value:"today",label:"Today"},{value:"last-night",label:"Last night"},{value:"all",label:"All activity"}]}/>
      {timeWindowSource === "manual" && <span className="org-meta">Custom period</span>}
    </header>
    <div className="org-studio-activity-well">{rowList}</div>
    <footer className="org-studio-activity-footer"><Link to="/org/inventory" state={{from:"/org"}} data-testid="org-inventory-link">Last night report</Link></footer>
  </section>;
  return <OrgViewerDialog
    open={open}
    onOpenChange={o=>{if(!o)resetAll();onOpenChange(o);}}
    testId="org-audit-timeline-modal"
    closeTestId="org-audit-timeline-close"
    title="Activity — every lead"
    subtitle="What your assistants did."
    size="h-[85vh] w-[min(1000px,94vw,var(--safe-w))]"
  >{filterBar}{rowList}</OrgViewerDialog>;
}
