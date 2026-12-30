/*
 * SwCampaignStartButton — "Start campaign" of a Shipwright 2.0 campaign: one
 * click starts `sw campaign`. Offered only where the export says no run works
 * on it; while one does, the lane's "Run attached" stands in its place. The
 * state afterwards is the lane's next read, never assumed.
 */
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, Flag } from "lucide-react";

import { campaignsKey } from "../../hooks/useCampaigns";
import type { Campaign } from "../../lib/campaignsApi";
import { startSwCampaign } from "../../lib/swStart";
import type { Project } from "../../types";
import { LaunchFailureNotice } from "./LaunchFailureNotice";

export function SwCampaignStartButton({
  campaign,
  project,
  strip = false,
}: {
  campaign: Campaign;
  project: Project | null | undefined;
  strip?: boolean;
}) {
  const projectId = project?.id ?? "";
  const qc = useQueryClient();
  const mutationKey = ["start-sw-campaign", projectId, campaign.slug];
  const refresh = () => qc.invalidateQueries({ queryKey: campaignsKey(projectId) });
  const start = useMutation<void, Error>({
    mutationKey,
    mutationFn: () => startSwCampaign(projectId, campaign.slug, campaign.steps.map((s) => s.id)),
    // held as pending until the lane has read the campaign again
    onSettled: refresh,
  });
  // the line's button and the card's share one start
  const pending = useIsMutating({ mutationKey }) > 0;
  const prefix = strip ? "strip-" : "";
  const look = strip ? "lane-strip-btn" : "lane-body-btn";
  const doStart = () => {
    if (!projectId || qc.isMutating({ mutationKey }) > 0) return;
    start.mutate();
  };

  if (!campaign.attachedRun && !campaign.swStartable && !start.error && !pending) return null;
  const content = (
    <>
      {campaign.attachedRun ? (
        <button
          type="button"
          disabled
          className={look}
          data-testid={`${prefix}campaign-start-${campaign.slug}`}
          title="A run is already attached to this campaign — launching again would spawn a second orchestrator."
        >
          <Bot size={14} aria-hidden="true" />
          Run attached
        </button>
      ) : (
        (campaign.swStartable || pending) && (
          <button
            type="button"
            onClick={doStart}
            disabled={!projectId || pending}
            data-testid={`${prefix}campaign-start-${campaign.slug}`}
            className={look}
            title={
              projectId
                ? `Launch every remaining sub-iterate, unattended, with ${campaign.swClient === "codex" ? "Codex" : "Claude"}`
                : "No project resolved"
            }
          >
            <Flag size={14} aria-hidden="true" />
            {pending ? "Starting…" : "Start campaign"}
          </button>
        )
      )}

      {start.error && !pending && (
        <LaunchFailureNotice
          testId={`${prefix}campaign-start-failure-${campaign.slug}`}
          failure={{ code: "sw_campaign", tone: "error", title: "Launch failed", sentence: start.error.message, actions: ["refresh"] }}
          actions={{ refresh: { onClick: () => { start.reset(); void refresh(); } } }}
        />
      )}
    </>
  );
  return strip ? content : <div className="flex flex-col gap-1.5">{content}</div>;
}
