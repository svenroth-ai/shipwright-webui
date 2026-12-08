/*
 * CampaignStrip — a campaign as one line (FR-01.38). Opening it shows the full
 * campaign card, which keeps every action (the launch buttons check the
 * dependency graph only inside the open card, so the line names the next step
 * instead of launching it). Which campaigns are open is remembered per slug.
 */
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { campaignLifecycleLabel, type Campaign } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { LaneStrip, type StripSegment } from "../common/LaneStrip";
import { CampaignLaneCard, LifecycleBadge } from "./CampaignLaneCard";

export function campaignNextStep(campaign: Campaign): string {
  if (campaignLifecycleLabel(campaign) === "draft") return "Next: start";
  return campaign.nextPending ? `Next: ${campaign.nextPending.id}` : "";
}

export function campaignSegments(campaign: Campaign): StripSegment[] {
  return campaign.steps.map((s) => {
    if (s.status === "complete") return "done";
    if (s.status === "in_progress") return "running";
    if (s.status === "failed" || s.status === "escalated") return "failed";
    // the next step is named in words; its mark stays neutral
    return "todo";
  });
}

export function CampaignStrip({ campaign, project }: { campaign: Campaign; project?: Project | null }) {
  const [collapsed, setCollapsed] = useLocalStorage<boolean>(
    `webui:campaign-card-collapsed:${campaign.slug}`,
    true,
  );
  return (
    <LaneStrip
      open={collapsed === false}
      onOpenChange={(open) => setCollapsed(!open)}
      testId={`campaign-strip-${campaign.slug}`}
      name={campaign.slug}
      state={<LifecycleBadge status={campaignLifecycleLabel(campaign)} />}
      progress={`${campaign.done} of ${campaign.total}`}
      segments={campaignSegments(campaign)}
      next={campaignNextStep(campaign)}
    >
      <CampaignLaneCard campaign={campaign} project={project} />
    </LaneStrip>
  );
}
