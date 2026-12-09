/*
 * CampaignsLane — the Task Board's Campaigns lane (FR-01.31/33). Extracted
 * verbatim from TaskBoardPage (which kept the lane inline) so the dismiss
 * affordance (iterate-2026-06-12) has a home without growing the grandfathered
 * TaskBoardPage file.
 *
 * Renders the active lane (`selectVisibleCampaigns` — would-be-visible minus
 * dismissed) plus a quiet "N erledigt · anzeigen" toggle that reveals the
 * dismissed list (`selectDismissedCampaigns`) with each card offering Restore.
 * Lane is hidden entirely (no wrapper, no layout shift) only when there is
 * nothing to show AND nothing dismissed. Each campaign is a one-line strip in
 * a lane that collapses, and hides through the board filter (FR-01.38).
 */

import { useMemo, useState } from "react";

import { useCampaigns } from "../../hooks/useCampaigns";
import {
  selectVisibleCampaigns,
  selectDismissedCampaigns,
  selectDraftCampaigns,
} from "../../lib/campaignsApi";
import type { Project } from "../../types";
import { useBoardLanePrefs } from "../../lib/boardLanePrefs";
import { BoardLane } from "./BoardLane";
import { CampaignStrip } from "./CampaignStrip";

export function CampaignsLane({
  projectId,
  project,
}: {
  /** Resolved active project id; null/undefined → the hook returns []. */
  projectId: string | null | undefined;
  /** Resolved active project (create-task cwd + projectId for the card actions). */
  project?: Project | null;
}) {
  // A hidden lane does not poll.
  const { hidden } = useBoardLanePrefs().campaigns;
  const campaignsQuery = useCampaigns(hidden ? null : projectId);
  const data = campaignsQuery.data ?? [];
  const drafts = useMemo(() => selectDraftCampaigns(data), [data]);
  const visible = useMemo(() => selectVisibleCampaigns(data), [data]);
  const dismissed = useMemo(() => selectDismissedCampaigns(data), [data]);
  const [showDismissed, setShowDismissed] = useState(false);

  if (drafts.length === 0 && visible.length === 0 && dismissed.length === 0) return null;

  return (
    <BoardLane
      lane="campaigns"
      title="Campaigns"
      count={drafts.length + visible.length}
      testId="task-board-campaigns-lane"
    >
      <div
        className="flex max-h-[40vh] flex-col gap-3 overflow-y-auto [&>*]:shrink-0"
        data-testid="task-board-campaigns-scroll"
      >
        {drafts.map((c) => (
          <CampaignStrip key={c.slug} campaign={c} project={project} />
        ))}
        {visible.map((c) => (
          <CampaignStrip key={c.slug} campaign={c} project={project} />
        ))}

        {dismissed.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setShowDismissed((v) => !v)}
              aria-expanded={showDismissed}
              data-testid="campaigns-show-dismissed-toggle"
              className="self-start text-[12px] font-medium text-[var(--muted)] transition hover:text-[var(--ink)] hover:underline"
            >
              {showDismissed
                ? "Erledigte ausblenden"
                : `${dismissed.length} erledigt · anzeigen`}
            </button>
            {showDismissed && (
              <div
                className="flex flex-col gap-3 opacity-60"
                data-testid="task-board-campaigns-dismissed"
              >
                {dismissed.map((c) => (
                  <CampaignStrip key={c.slug} campaign={c} project={project} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </BoardLane>
  );
}
