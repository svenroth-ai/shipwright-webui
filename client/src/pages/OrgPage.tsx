/*
 * OrgPage — the operator's Organization overview (FR-01.71). Chart → shared
 * documents (view-only) → one card per lead, in that fixed order (AC-1).
 *
 * Presence handling mirrors `useOrgChartPresence()`'s 4-state contract
 * (iterate spec Design Notes, "Nav presence"): `loading` → page-level
 * loading state; `present` → render; `broken` → render WITH the page-level
 * error naming the failure (AC-7, never a blank/broken screen); `absent` →
 * the "not installed" empty state (AC-6b) — this is the SAME hook the nav
 * entries filter on, so a direct `/org` visit and the nav entry agree. The
 * header's "Last night" / "New assistant" links render only when `present`
 * (assistant-sessions WU B1). The one exception (WU 9A): with no state file
 * but a Leadwright CLI that answers contract version 1, the "not set up"
 * state offers to create the first assistant (`FirstAssistantLink`).
 *
 * WU 14A (AS-8, AS-18): the chart is the "Who steers whom" tree on the light
 * grey surface; archived assistants are off it and sit behind the
 * "n archived assistants" link right below it, each with Restore. Both
 * render only when `present`; absent keeps the named not-set-up state,
 * never an empty chart.
 */

import { useState } from "react";
import { Link } from "react-router-dom";

import { PageHead } from "../components/common/PageHead";
import { OrgChart } from "../components/org/OrgChart";
import { OrgArchivedList } from "../components/org/OrgArchivedList";
import { OrgSharedDocs } from "../components/org/OrgSharedDocs";
import { LeadCard } from "../components/org/LeadCard";
import { OrgThreadList } from "../components/org/OrgThread";
import { AuditTimelineModal } from "../components/org/AuditTimelineModal";
import { LeadwrightNotSetUp } from "../components/org/LeadwrightNotSetUp";
import { FirstAssistantLink } from "../components/org/FirstAssistantLink";
import { useOrgChartPresence } from "../hooks/useOrgChartPresence";
import { useOrgChart } from "../hooks/useOrgChart";
import { useOrgRoster } from "../hooks/useOrgRoster";
import { useOrgThreads } from "../hooks/useOrgThreads";

export default function OrgPage() {
  const presence = useOrgChartPresence();
  const [activityOpen, setActivityOpen] = useState(false);
  const { data: roster } = useOrgRoster();

  return (
    <div className="org-page flex h-full flex-col bg-[var(--color-bg)]" data-testid="org-page">
      <PageHead
        title="Org"
        testId="org-header"
        // Flips the --color-* aliases to light values: the buttons sit on the dark title bar.
        actionsClassName="chrome-dark-controls"
        actions={
          <div className="flex items-center gap-2">
            {presence === "present" && roster && roster.leads.length > 0 ? (
              <button
                type="button"
                onClick={() => setActivityOpen(true)}
                data-testid="org-activity-button"
                className="rounded-[var(--radius-button,8px)] border border-[var(--color-border,#e0dbd4)] px-3 py-1.5 text-[13px] font-medium text-[var(--color-text)] hover:bg-[var(--color-muted-bg,#ede8e1)]"
              >
                Activity
              </button>
            ) : null}
            {/* Leadwright features activate only when Leadwright is present
                (assistant-sessions WU B1): no header links while absent,
                loading, or broken. */}
            {presence === "present" ? (
              <>
                <Link
                  to="/org/inventory"
                  data-testid="org-inventory-link"
                  className="rounded-[var(--radius-button,8px)] border border-[var(--color-border,#e0dbd4)] px-3 py-1.5 text-[13px] font-medium text-[var(--color-text)] hover:bg-[var(--color-muted-bg,#ede8e1)]"
                >
                  Last night
                </Link>
                <Link
                  to="/org/new-lead"
                  data-testid="org-new-lead-button"
                  className="rounded-[var(--radius-button,8px)] border border-[var(--color-border,#e0dbd4)] px-3 py-1.5 text-[13px] font-medium text-[var(--color-text)] hover:bg-[var(--color-muted-bg,#ede8e1)]"
                >
                  New assistant
                </Link>
              </>
            ) : null}
          </div>
        }
      />
      {roster && (
        <AuditTimelineModal
          open={activityOpen}
          onOpenChange={setActivityOpen}
          leads={roster.leads.map((l) => ({ leadId: l.leadId, name: l.name }))}
        />
      )}
      <div className="flex-1 overflow-y-auto">
        {presence === "loading" && (
          <div className="page-container w-full" style={{ padding: "32px 0" }}>
            <span style={{ color: "var(--color-muted)", fontSize: 13 }}>Loading…</span>
          </div>
        )}
        {presence === "absent" && (
          <div className="page-container w-full" style={{ padding: "32px 0" }}>
            <LeadwrightNotSetUp testId="org-page-not-installed" subject="your organization" />
            <FirstAssistantLink />
          </div>
        )}
        {presence === "broken" && <OrgPageErrorState />}
        {presence === "present" && <OrgPageContent />}
      </div>
    </div>
  );
}

function OrgPageErrorState() {
  const { error } = useOrgChart();
  return (
    <div
      className="page-container w-full"
      data-testid="org-page-broken"
      role="alert"
      style={{ padding: "32px 0" }}
    >
      <p style={{ fontSize: 13, color: "var(--color-error)" }}>
        Couldn't load your organization: {error instanceof Error ? error.message : "unknown error"}
      </p>
    </div>
  );
}

function OrgPageContent() {
  const { data: roster, isLoading, error } = useOrgRoster();
  const { data: chart } = useOrgChart();
  const { data: threads } = useOrgThreads();

  if (isLoading || !chart) {
    return (
      <div className="page-container w-full" style={{ padding: "32px 0" }}>
        <span style={{ color: "var(--color-muted)", fontSize: 13 }}>Loading…</span>
      </div>
    );
  }
  if (error || !roster) {
    return (
      <div className="page-container w-full" role="alert" style={{ padding: "32px 0" }}>
        <span style={{ color: "var(--color-error)", fontSize: 13 }}>
          Couldn't load your leads: {error instanceof Error ? error.message : "unknown error"}
        </span>
      </div>
    );
  }

  const nameOf = new Map(roster.leads.map((l) => [l.leadId, l.name]));
  return (
    <div className="page-container w-full" style={{ paddingBottom: "24px" }}>
      <OrgChart chart={chart} roster={roster.leads} />
      <OrgArchivedList />
      <OrgSharedDocs />
      <div className="leadlist" data-testid="org-lead-list" style={{ padding: "0 18px 18px" }}>
        {roster.leads.map((lead) => (
          <div key={lead.leadId}>
            <LeadCard
              lead={lead}
              reportsToName={lead.reportsTo === null ? undefined : nameOf.get(lead.reportsTo)}
              pageHref={`/org/assistants/${encodeURIComponent(lead.leadId)}`}
            />
            <OrgThreadList cards={threads?.[lead.leadId]} />
          </div>
        ))}
      </div>
    </div>
  );
}
