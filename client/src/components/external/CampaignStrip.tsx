/*
 * CampaignStrip — a campaign as one line with the button for its next step
 * (FR-01.38). Opening it shows the full campaign card, which keeps every
 * action. Which campaigns are open is remembered per slug.
 */
import { Flag } from "lucide-react";

import { useCampaignStepSessions } from "../../hooks/useCampaignStepSession";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { campaignLifecycleLabel, type Campaign } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { LaneStrip, type StripSegment } from "../common/LaneStrip";
import { CampaignLaneCard, LifecycleBadge } from "./CampaignLaneCard";
import { CampaignStripAction } from "./CampaignStripAction";

export function campaignSegments(campaign: Campaign, live: (stepId: string) => boolean = () => false): StripSegment[] {
  return campaign.steps.map((s) => {
    if (s.status === "complete") return "done";
    if (s.status === "in_progress" || live(s.id)) return "running";
    if (s.status === "failed" || s.status === "escalated") return "failed";
    // the next step is named on the button; its mark stays neutral
    return "todo";
  });
}

export function CampaignStrip({ campaign, project }: { campaign: Campaign; project?: Project | null }) {
  const [collapsed, setCollapsed] = useLocalStorage<boolean>(
    `webui:campaign-card-collapsed:${campaign.slug}`,
    true,
  );
  const sessionOf = useCampaignStepSessions(project?.id, campaign.slug);
  return (
    <LaneStrip
      open={collapsed === false}
      onOpenChange={(open) => setCollapsed(!open)}
      testId={`campaign-strip-${campaign.slug}`}
      name={campaign.slug}
      icon={<Flag size={16} />}
      state={<LifecycleBadge status={campaignLifecycleLabel(campaign)} />}
      progress={`${campaign.done} of ${campaign.total}`}
      segments={campaignSegments(campaign, (id) => !campaign.readOnly && Boolean(sessionOf(id).openTaskId))}
      action={<CampaignStripAction campaign={campaign} project={project} />}
    >
      <CampaignLaneCard campaign={campaign} project={project} />
    </LaneStrip>
  );
}
