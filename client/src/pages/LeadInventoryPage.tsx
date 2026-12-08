/*
 * LeadInventoryPage — the lead inventory viewer (iterate-2026-09-08-lead-
 * inventory-page, FR-01.71(G)). The PO opens it in the morning and sees
 * what a lead did overnight, on whose authority, and where it needed him.
 *
 * A viewer, like `/org` is today — no org-chart editing, no terminal button
 * (card W15 owns that slot; omitted here entirely per Architecture Review,
 * not stubbed). Presence handling mirrors OrgPage's 4-state
 * `useOrgChartPresence()` contract exactly — the SAME hook the nav filters
 * on — so a broken chart never renders a blank page.
 *
 * ONE bounded scroller under the title bar (rule 27, the Diagnostics
 * pattern) — the shell never scrolls.
 *
 * Mobile app (FR-01.38): one Org panel per lead with hairline rows
 * (org-panels.css); a phone has a back arrow to the Org page.
 */

import { PageHead } from "../components/common/PageHead";
import { AuthorityPanel } from "../components/leadInventory/AuthorityPanel";
import { BeatList } from "../components/leadInventory/BeatList";
import { NeedsYou } from "../components/leadInventory/NeedsYou";
import { useOrgChartPresence } from "../hooks/useOrgChartPresence";
import { useOrgChart } from "../hooks/useOrgChart";
import { useLeadInventory } from "../hooks/useLeadInventory";
import { useOrgThreads } from "../hooks/useOrgThreads";
import { useWidthClass } from "../hooks/useWidthClass";
import { LeadwrightNotSetUp } from "../components/org/LeadwrightNotSetUp";
import "../styles/leadInventory.css";

export default function LeadInventoryPage() {
  const presence = useOrgChartPresence();
  const phone = useWidthClass() === "compact";

  return (
    <div className="lead-inventory-page flex h-full flex-col bg-[var(--color-bg)]" data-testid="lead-inventory-page">
      <PageHead
        title="Lead Inventory"
        sub="What your assistants did overnight, on whose authority, and where they needed you."
        testId="lead-inventory-header"
        back={phone ? { to: "/org", label: "Back to Org" } : undefined}
      />
      <div className="org-ground flex-1 overflow-y-auto">
        <div className="page-container org-stack w-full">
          {presence === "loading" && <p className="org-note">Loading…</p>}
          {presence === "absent" && (
            <div className="org-note">
              <LeadwrightNotSetUp testId="lead-inventory-not-installed" subject="their inventory" />
            </div>
          )}
          {presence === "broken" && <LeadInventoryErrorState />}
          {presence === "present" && <LeadInventoryContent />}
        </div>
      </div>
    </div>
  );
}

function LeadInventoryErrorState() {
  const { error } = useOrgChart();
  return (
    <p className="org-note" data-testid="lead-inventory-broken" role="alert">
      Couldn't load your organization: {error instanceof Error ? error.message : "unknown error"}
    </p>
  );
}

function LeadInventoryContent() {
  const { data: chart, isLoading: chartLoading } = useOrgChart();
  const { data: inventory, isLoading: inventoryLoading, error } = useLeadInventory();
  const { data: threads, isLoading: threadsLoading, error: threadsError } = useOrgThreads();

  if (chartLoading || inventoryLoading || !chart) {
    return <p className="org-note">Loading…</p>;
  }
  if (error || !inventory) {
    return (
      <p className="org-note" role="alert">
        Couldn't load lead activity: {error instanceof Error ? error.message : "unknown error"}
      </p>
    );
  }

  const leadIds = Object.keys(chart.leads);
  if (leadIds.length === 0) {
    return (
      <p className="org-note" data-testid="lead-inventory-no-leads">
        No AI leads are set up yet.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6" data-testid="lead-inventory-list">
      {leadIds.map((leadId) => {
        const chartLead = chart.leads[leadId];
        const entry = inventory[leadId];
        return (
          <section key={leadId} data-testid={`lead-inventory-section-${leadId}`} className="lead-inventory-section org-panel">
            <header className="org-panel-h">
              <h2>{chartLead.name}</h2>
              <span className="org-panel-sub">{chartLead.domain}</span>
            </header>
            <div className="org-card org-rows">
              {entry ? (
                <>
                  <div className="lead-inventory-row">
                    <AuthorityPanel authority={entry.authority} />
                  </div>
                  <div className="lead-inventory-row">
                    <BeatList beats={entry.beats} totalBeatsInRegister={entry.totalBeatsInRegister} register={entry.register} />
                  </div>
                </>
              ) : (
                <p className="lead-inventory-row org-muted m-0">No inventory data for this lead</p>
              )}
              <div className="lead-inventory-row">
                <NeedsYou cards={threads?.[leadId]} isLoading={threadsLoading} error={threadsError} />
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
