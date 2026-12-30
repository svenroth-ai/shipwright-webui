/*
 * CampaignLaneCard — the body of an opened campaign strip (FR-01.33), laid out
 * as in the prototype: icon, name and state; the steps as one bordered row each;
 * the campaign-wide actions below. The strip's line carries the progress, so the
 * card repeats no bar and no count. Read + launch only: a ready (or, without a
 * scheduler answer, the next) step has its own Launch (FR-01.36), a draft has
 * Start campaign (FR-01.61), a running one Launch autonomous (FR-01.34).
 *
 * The Description (intent) disclosure is closed by default and remembered per
 * campaign slug.
 */

import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, ExternalLink, Flag } from "lucide-react";

import type { Campaign, CampaignLifecycleStatus } from "../../lib/campaignsApi";
import { campaignLifecycleLabel } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useStandaloneView } from "../../lib/standaloneView";
import { CampaignStepLaunchButton } from "./CampaignStepLaunchButton";
import { CampaignAutonomousLaunchButton } from "./CampaignAutonomousLaunchButton";
import { useCampaignLaunchState } from "../../hooks/useCampaignLaunchState";
import { CampaignDagSteps } from "./CampaignDagSteps";
import { CampaignStartButton } from "./CampaignStartButton";
import { CampaignDismissButton } from "./CampaignDismissButton";

const LIFECYCLE_WORD: Record<CampaignLifecycleStatus, string> = {
  draft: "Not started",
  active: "Active",
  complete: "Complete",
};

/** Lifecycle status pill (FR-01.61) — draft / active / complete, so a draft is
 *  no longer visually identical to a running campaign. Legacy `null` resolves
 *  via the done/total heuristic (`campaignLifecycleLabel`). */
export function LifecycleBadge({ status }: { status: CampaignLifecycleStatus }) {
  const tone: Record<CampaignLifecycleStatus, { bg: string; fg: string }> = {
    draft: { bg: "var(--color-muted-bg)", fg: "var(--color-muted)" },
    active: { bg: "var(--color-success-bg, #e7f6ec)", fg: "var(--color-success-text, #16a34a)" },
    complete: { bg: "var(--color-success-bg, #e7f6ec)", fg: "var(--color-success-text, #16a34a)" },
  };
  return (
    <span
      data-status={status}
      className="sw-lane-pill shrink-0 whitespace-nowrap rounded-full px-2 py-[1px] text-[12px] font-semibold"
      style={{ background: tone[status].bg, color: tone[status].fg }}
    >
      {LIFECYCLE_WORD[status]}
    </span>
  );
}

export function CampaignLaneCard({
  campaign,
  project,
}: {
  campaign: Campaign;
  /** Resolved active project — required for the autonomous-launch action
   *  (create-task cwd + projectId). Null when "All projects" / unresolved. */
  project?: Project | null;
}) {
  const standaloneView = useStandaloneView();
  const [descOpen, setDescOpen] = useLocalStorage<boolean>(
    `webui:campaign-desc-open:${campaign.slug}`,
    false,
  );

  const lifecycle = campaignLifecycleLabel(campaign);
  const isDraft = lifecycle === "draft";

  // The scheduler's ready/blocked verdict — asked only while the card is mounted
  // (its strip is open) and the campaign is running.
  const { readiness, useNext, unchecked, fallbackNotice, banner } = useCampaignLaunchState(
    campaign,
    project?.id,
    !isDraft && !campaign.derivedFromEvents && !campaign.readOnly,
  );
  const nextRow = campaign.steps.some((s) => s.id === campaign.nextPending?.id);

  return (
    <div
      className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
      data-testid={`campaign-lane-card-${campaign.slug}`}
    >
      {/* Header — icon, name over state, triage link, dismiss. */}
      <div className="flex items-center gap-2">
        <Flag size={16} aria-hidden="true" className="shrink-0 text-[var(--muted)]" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-semibold text-[var(--ink)]">{campaign.slug}</span>
          <span className="flex flex-wrap items-center gap-x-2 text-[12px] text-[var(--muted)]">
            <span data-testid={`campaign-status-${campaign.slug}`} data-status={lifecycle}>
              {LIFECYCLE_WORD[lifecycle]}
            </span>
            {campaign.derivedFromEvents && (
              <span
                data-testid={`campaign-events-badge-${campaign.slug}`}
                title="Reconstructed from the tracked event log — this campaign's planning dir isn't present on this checkout, so only completed sub-iterates are shown."
              >
                events
              </span>
            )}
            {campaign.branchStrategy && <span>{campaign.branchStrategy}</span>}
          </span>
        </div>
        {campaign.expandsTriage && !standaloneView && (
          <Link
            to="/triage"
            className="inline-flex shrink-0 items-center gap-1 text-[12px] text-[var(--color-primary)] hover:underline"
            title={`Promoted from triage ${campaign.expandsTriage}`}
            data-testid={`campaign-triage-link-${campaign.slug}`}
          >
            <ExternalLink size={11} />
            {campaign.expandsTriage}
          </Link>
        )}
        {/* Board quittance: Erledigt → hide, Wiederherstellen → back. */}
        <CampaignDismissButton campaign={campaign} project={project} />
      </div>

      {/* Description (intent) — collapsible, closed by default, like the
          TaskDetail description disclosure. */}
      {campaign.intent && (
        <div data-testid={`campaign-description-${campaign.slug}`}>
          <button
            type="button"
            onClick={() => setDescOpen(!descOpen)}
            aria-expanded={descOpen}
            data-testid={`campaign-description-toggle-${campaign.slug}`}
            className="inline-flex items-center gap-1 text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--color-muted)] transition hover:text-[var(--color-text,#1a1a1a)]"
          >
            {descOpen ? (
              <ChevronDown size={12} aria-hidden="true" />
            ) : (
              <ChevronRight size={12} aria-hidden="true" />
            )}
            <span>Description</span>
          </button>
          {descOpen && (
            <div
              data-testid={`campaign-description-body-${campaign.slug}`}
              className="mt-1 max-h-[160px] overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-button,8px)] border border-[var(--color-border)] bg-[var(--color-bg,#f5f0eb)] px-2.5 py-1.5 text-[12px] leading-[1.5] text-[var(--color-text,#111827)]"
            >
              {campaign.intent}
            </div>
          )}
        </div>
      )}

      {/* Dependency-graph steps (edges, scheduler verdict, per-unit guided launch) */}
      {banner && (
        <div
          data-testid={`campaign-readiness-banner-${campaign.slug}`}
          data-tone={banner.tone}
          className={"text-[12px] " + (banner.tone === "warn" ? "text-[var(--color-warning-text,#b45309)]" : "text-[var(--color-muted)]")}
        >
          {banner.text}
        </div>
      )}
      {campaign.swNote && (
        <div data-testid={`campaign-readiness-banner-${campaign.slug}`} data-tone="muted" className="text-[12px] text-[var(--color-muted)]">
          {campaign.swNote}
        </div>
      )}
      <CampaignDagSteps
        campaign={campaign}
        project={project}
        readiness={readiness}
        uncheckedNotice={unchecked}
        nextLaunch={!isDraft && useNext ? { notice: fallbackNotice } : null}
      />

      {/* Draft → Start campaign; else the unattended run. The hand-launch sits
          on its step's row; only a step missing from the list (or none left)
          keeps the button down here. */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {campaign.readOnly || isDraft ? (
          <CampaignStartButton campaign={campaign} project={project} />
        ) : (
          <>
            {useNext && !nextRow && (
              <CampaignStepLaunchButton campaign={campaign} project={project} notice={fallbackNotice} />
            )}
            <CampaignAutonomousLaunchButton campaign={campaign} project={project} />
          </>
        )}
      </div>
    </div>
  );
}
