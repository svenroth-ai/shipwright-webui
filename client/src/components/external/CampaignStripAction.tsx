/*
 * CampaignStripAction — the button on a closed campaign line (FR-01.38): "Start
 * campaign" for a draft, else "Launch <step>". Same components, dialogs and
 * server checks as inside the card. With dependencies between steps the
 * scheduler is asked which step is ready; without them only once the confirm
 * dialog opens, so an unchecked launch is still said there.
 */
import { useState } from "react";

import { useCampaignLaunchState } from "../../hooks/useCampaignLaunchState";
import { unitFor } from "../../lib/campaignReadinessApi";
import { campaignLifecycleLabel, type Campaign } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { CampaignStartButton } from "./CampaignStartButton";
import { CampaignStepLaunchButton } from "./CampaignStepLaunchButton";

function StripLaunch({ campaign, project }: { campaign: Campaign; project?: Project | null }) {
  const [confirming, setConfirming] = useState<{ stepId?: string } | null>(null);
  const hasEdges = campaign.steps.some((s) => (s.dependsOn?.length ?? 0) > 0);
  const state = useCampaignLaunchState(campaign, project?.id, hasEdges || confirming !== null);

  let target: { stepId?: string } | null = null;
  if (state.useNext || campaign.attachedRun) target = campaign.nextPending?.specPath ? {} : null;
  else if (state.readiness?.status === "report") {
    const report = state.readiness.report;
    const ready = campaign.steps.find((s) => unitFor(report, s.id)?.ready);
    target = ready ? { stepId: ready.id } : null;
  }
  // the step named in an open dialog stays, whatever a later answer says
  const shown = confirming ?? target;
  if (!shown) return null;
  return (
    <CampaignStepLaunchButton
      campaign={campaign}
      project={project}
      stepId={shown.stepId}
      strip
      notice={shown.stepId ? state.unchecked : state.fallbackNotice}
      onDialogOpenChange={(open) => setConfirming(open ? shown : null)}
    />
  );
}

export function CampaignStripAction({ campaign, project }: { campaign: Campaign; project?: Project | null }) {
  const lifecycle = campaignLifecycleLabel(campaign);
  if (campaign.dismissed || lifecycle === "complete") return null;
  if (lifecycle === "draft") return <CampaignStartButton campaign={campaign} project={project} strip />;
  if (campaign.derivedFromEvents) return null;
  return <StripLaunch campaign={campaign} project={project} />;
}
