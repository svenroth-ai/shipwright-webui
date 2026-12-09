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
 * WU 14A (AS-8, AS-18): the chart is the tree of who steers whom; archived assistants are off it and sit behind the
 * "n archived assistants" link right below it, each with Restore. Both
 * render only when `present`; absent keeps the named not-set-up state,
 * never an empty chart.
 *
 * Mobile app (FR-01.38): dark panels with light cards (org-panels.css). A
 * phone has a back arrow to More, keeps "New assistant" as a plus button in the
 * title bar and shows Activity and Last night above the chart.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { History, Moon, Plus } from "lucide-react";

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
import { useWidthClass } from "../hooks/useWidthClass";

// Dark title-bar buttons; `chrome-dark-controls` flips the colour aliases to light.
const HEAD_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-[var(--radius-button,8px)] border border-[var(--color-border,#e0dbd4)] px-3 py-1.5 text-[13px] font-medium text-[var(--color-text)] hover:bg-[var(--color-muted-bg,#ede8e1)] pointer-coarse:min-h-[44px] pointer-coarse:text-[14px]";

export default function OrgPage() {
  const presence = useOrgChartPresence();
  const [activityOpen, setActivityOpen] = useState(false);
  const { data: roster } = useOrgRoster();
  const phone = useWidthClass() === "compact";

  // Leadwright features activate only when Leadwright is present (assistant-sessions
  // WU B1): no links while absent, loading, or broken.
  const present = presence === "present";
  const activity = (className: string) =>
    present && roster && roster.leads.length > 0 ? (
      <button type="button" onClick={() => setActivityOpen(true)} data-testid="org-activity-button" className={className}>
        <History size={16} aria-hidden="true" />
        Activity
      </button>
    ) : null;
  const lastNight = (className: string) =>
    present ? (
      <Link to="/org/inventory" state={{ from: "/org" }} data-testid="org-inventory-link" className={className} title="What your assistants did overnight">
        <Moon size={16} aria-hidden="true" />
        Last night
      </Link>
    ) : null;
  const newAssistant = present ? (
    <Link
      to="/org/new-lead"
      state={{ from: "/org" }}
      data-testid="org-new-lead-button"
      className={`${HEAD_BUTTON}${phone ? " h-11 w-11 !border-0 !px-0" : ""}`}
      aria-label={phone ? "New assistant" : undefined}
    >
      <Plus size={phone ? 20 : 16} aria-hidden="true" />
      {phone ? null : "New assistant"}
    </Link>
  ) : null;

  return (
    <div className="org-page flex h-full flex-col bg-[var(--color-bg)]" data-testid="org-page">
      <PageHead
        title="Org"
        testId="org-header"
        back={phone ? { to: "/more", label: "Back to More" } : undefined}
        actionsClassName="chrome-dark-controls"
        actions={
          <div className="flex items-center gap-2">
            {phone ? null : activity(HEAD_BUTTON)}
            {phone ? null : lastNight(HEAD_BUTTON)}
            {newAssistant}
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
      <div className="org-ground flex-1 overflow-y-auto">
        <div className="page-container org-stack w-full">
          {phone && present ? (
            <div className="flex flex-wrap gap-2" data-testid="org-phone-tools">
              {activity("btn-outline")}
              {lastNight("btn-outline")}
            </div>
          ) : null}
          {presence === "loading" && <p className="org-note">Loading…</p>}
          {presence === "absent" && (
            <div className="org-note">
              <LeadwrightNotSetUp testId="org-page-not-installed" subject="your organization" />
              <FirstAssistantLink />
            </div>
          )}
          {presence === "broken" && <OrgPageErrorState />}
          {present && <OrgPageContent />}
        </div>
      </div>
    </div>
  );
}

function OrgPageErrorState() {
  const { error } = useOrgChart();
  return (
    <p className="org-note" data-testid="org-page-broken" role="alert">
      Couldn't load your organization: {error instanceof Error ? error.message : "unknown error"}
    </p>
  );
}

function OrgPageContent() {
  const { data: roster, isLoading, error } = useOrgRoster();
  const { data: chart } = useOrgChart();
  const { data: threads } = useOrgThreads();

  if (isLoading || !chart) {
    return <p className="org-note">Loading…</p>;
  }
  if (error || !roster) {
    return (
      <p className="org-note" role="alert">
        Couldn't load your leads: {error instanceof Error ? error.message : "unknown error"}
      </p>
    );
  }

  const nameOf = new Map(roster.leads.map((l) => [l.leadId, l.name]));
  return (
    <>
      <OrgChart chart={chart} roster={roster.leads} />
      <OrgArchivedList />
      <OrgSharedDocs />
      <section className="org-panel" aria-labelledby="org-assistants-h">
        <div className="org-panel-h">
          <h2 id="org-assistants-h">Assistants</h2>
        </div>
        <div className="leadlist" data-testid="org-lead-list">
          {roster.leads.map((lead) => (
            <div key={lead.leadId} className="leadwrap">
              <LeadCard
                lead={lead}
                reportsToName={lead.reportsTo === null ? undefined : nameOf.get(lead.reportsTo)}
                pageHref={`/org/assistants/${encodeURIComponent(lead.leadId)}`}
                threads={<OrgThreadList cards={threads?.[lead.leadId]} />}
              />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
