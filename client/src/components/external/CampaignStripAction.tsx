/*
 * CampaignStripAction — the button on a closed campaign line (FR-01.38): "Start
 * campaign" for a draft, else "Launch <step>". Same components, dialogs and
 * server checks as inside the card. With dependencies between steps the
 * scheduler is asked which step is ready; without them only once the confirm
 * dialog opens, so an unchecked launch is still said there.
 */
import { useState } from "react";

import { useCampaignLaunchState } from "../../hooks/useCampaignLaunchState";
import { useCampaignStepSessions } from "../../hooks/useCampaignStepSession";
import { unitFor } from "../../lib/campaignReadinessApi";
import { campaignLifecycleLabel, type Campaign } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { CampaignStartButton } from "./CampaignStartButton";
import { CampaignStepLaunchButton } from "./CampaignStepLaunchButton";

function StripLaunch({ campaign, project }: { campaign: Campaign; project?: Project | null }) {
  const [confirming, setConfirming] = useState<{ stepId?: string; pinned?: string } | null>(null);
  const hasEdges = campaign.steps.some((s) => (s.dependsOn?.length ?? 0) > 0);
  // a closed line asks rarely; the dialog asks like the open card does
  const state = useCampaignLaunchState(campaign, project?.id, hasEdges || confirming !== null, { idle: confirming === null });

  const sessionOf = useCampaignStepSessions(project?.id, campaign.slug);
  let target: { stepId?: string } | null = null;
  if (state.useNext || campaign.attachedRun) target = campaign.nextPending?.specPath ? {} : null;
  else if (state.readiness?.status === "report") {
    const report = state.readiness.report;
    const ready = campaign.steps.find((s) => unitFor(report, s.id)?.ready);
    target = ready ? { stepId: ready.id } : null;
  }
  // nothing to launch but a step with a live session: the line opens that one
  const live = campaign.steps.find((s) => s.status !== "complete" && sessionOf(s.id).openTaskId);
  // the button stays while its dialog is open, whatever a later answer says
  const shown = confirming ?? target ?? (live ? { stepId: live.id } : null);
  if (!shown) return null;
  const report = state.readiness?.status === "report" ? state.readiness.report : null;
  const unit = report?.supported && !report.finalized && confirming?.pinned ? unitFor(report, confirming.pinned) : undefined;
  return (
    <CampaignStepLaunchButton
      campaign={campaign}
      project={project}
      stepId={shown.stepId}
      strip
      notice={shown.stepId ? state.unchecked : state.fallbackNotice}
      blocked={unit && !unit.ready ? `The scheduler no longer reports ${unit.id} as ready. Close this and check the campaign.` : null}
      onDialogOpenChange={(open, pinned) => {
        setConfirming(open ? { stepId: shown.stepId, pinned } : null);
        if (open && hasEdges) state.refetch();
      }}
    />
  );
}

export function CampaignStripAction({ campaign, project }: { campaign: Campaign; project?: Project | null }) {
  const lifecycle = campaignLifecycleLabel(campaign);
  if (campaign.dismissed || lifecycle === "complete") return null;
  if (campaign.readOnly) return <CampaignStartButton campaign={campaign} project={project} strip />;
  if (lifecycle === "draft") return <CampaignStartButton campaign={campaign} project={project} strip />;
  if (campaign.derivedFromEvents) return null;
  return <StripLaunch campaign={campaign} project={project} />;
}
