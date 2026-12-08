/*
 * CampaignStrip — a campaign as one line (FR-01.38). Opening it shows the full
 * campaign card, which keeps every action (the launch buttons check the
 * dependency graph only inside the open card, so the line names the next step
 * instead of launching it).
 */
import { campaignLifecycleLabel, type Campaign } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { LaneStrip } from "../common/LaneStrip";
import { CampaignLaneCard } from "./CampaignLaneCard";

export function campaignNextStep(campaign: Campaign): string {
  if (campaignLifecycleLabel(campaign) === "draft") return "Next: start";
  return campaign.nextPending ? `Next: ${campaign.nextPending.id}` : "";
}

export function CampaignStrip({ campaign, project }: { campaign: Campaign; project?: Project | null }) {
  const status = campaignLifecycleLabel(campaign);
  return (
    <LaneStrip
      testId={`campaign-strip-${campaign.slug}`}
      name={campaign.slug}
      state={<span className="lane-pill" data-tone={status}>{status}</span>}
      progress={`${campaign.done}/${campaign.total}`}
      next={campaignNextStep(campaign)}
    >
      <CampaignLaneCard campaign={campaign} project={project} forceOpen />
    </LaneStrip>
  );
}
