/*
 * CampaignStartButton — the board's Start-Campaign affordance (FR-01.61, A17).
 *
 * A `draft` campaign lived only in Triage before this: the board rendered it
 * identically to an active one and offered no way to start it. This CTA wires
 * the board to the EXISTING `useStartCampaign()` → `POST …/start` (the SAME
 * single WebUI campaign-state write the triage modal uses — no second code
 * path). A refused start (403 / 404 / 409 / 422 / 503) is surfaced as a
 * persistent inline `<LaunchFailureNotice>`, code-specific, never a toast (AC3).
 */

import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { Flag } from "lucide-react";

import type { Campaign } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { startCampaignKey, useStartCampaign } from "../../hooks/useStartCampaign";
import { campaignsKey } from "../../hooks/useCampaigns";
import { resolveLaunchFailure } from "../../lib/launchFailure";
import { LaunchFailureNotice } from "./LaunchFailureNotice";
import { SwCampaignStartButton } from "./SwCampaignStartButton";

export function CampaignStartButton(props: {
  campaign: Campaign;
  project: Project | null | undefined;
  strip?: boolean;
}) {
  // A 2.0 campaign is started through `sw`, not by setting its status.
  return props.campaign.readOnly ? <SwCampaignStartButton {...props} /> : <StatusStartButton {...props} />;
}

function StatusStartButton({
  campaign,
  project,
  strip = false,
}: {
  campaign: Campaign;
  project: Project | null | undefined;
  /** The button on the closed campaign line instead of the one in the card. */
  strip?: boolean;
}) {
  const projectId = project?.id ?? "";
  const qc = useQueryClient();
  const start = useStartCampaign(projectId);

  const outcome = start.data;
  const failure =
    outcome && !outcome.ok ? resolveLaunchFailure({ source: "server", code: outcome.error }) : null;

  // shared by the line's button and the card's: one start at a time
  const mine = {
    mutationKey: startCampaignKey(projectId),
    predicate: (m: { state: { variables?: unknown } }) => m.state.variables === campaign.slug,
  };
  const pending = useIsMutating(mine) > 0;
  const prefix = strip ? "strip-" : "";

  const doStart = () => {
    if (!projectId || qc.isMutating(mine) > 0) return;
    start.mutate(campaign.slug);
  };

  const content = (
    <>
      <button
        type="button"
        onClick={doStart}
        disabled={!projectId || pending}
        data-testid={`${prefix}campaign-start-${campaign.slug}`}
        className={strip ? "lane-strip-btn" : "lane-body-btn"}
        title={projectId ? "Set this campaign active so its steps can be launched" : "No project resolved"}
      >
        <Flag size={14} aria-hidden="true" />
        {pending ? "Starting…" : "Start campaign"}
      </button>

      {failure && (
        <LaunchFailureNotice
          testId={`${prefix}campaign-start-failure-${campaign.slug}`}
          failure={failure}
          busy={start.isPending}
          actions={{
            retry: { onClick: doStart },
            refresh: {
              onClick: () => void qc.invalidateQueries({ queryKey: campaignsKey(projectId) }),
            },
            "open-project-settings": { href: "/projects" },
          }}
        />
      )}
    </>
  );
  return strip ? content : <div className="flex flex-col gap-1.5">{content}</div>;
}
