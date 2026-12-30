/*
 * TriageDetailModal — one entry's details (FR-01.30, FR-01.38): beside the list
 * or as a bottom sheet (DetailFrame, as in the Inbox). While a referenced file
 * is open it is the wide dialog with the file as a second column. Held by the
 * page, so what was typed survives turning the device.
 */
import { useEffect, useState } from "react";

import type { TriageItem } from "../../lib/triageApi";
import {
  useDismissTriageItem,
  useTriageDisplayItem,
  useTriageDrift,
} from "../../hooks/useTriage";
import { useAliveRef } from "../../hooks/useAliveRef";
import { useProjectActions } from "../../hooks/useProjectActions";
import { useStartCampaign } from "../../hooks/useStartCampaign";
import { useTriageWritePending } from "../../hooks/useSnoozePending";
import { useForgetDraftsWith } from "../../lib/useDraft";
import { DetailFrame } from "../common/DetailFrame";
import { useDetailHost } from "../common/detailSelection";
import { useTriageAction } from "./triageActionContext";
import { amendDraftKeys } from "./TriageAmendForm";
import { CampaignStartCta } from "./CampaignStartCta";
import { PromoteModal } from "./PromoteModal";
import { TriageDetailActions } from "./TriageDetailActions";
import { TriageDetailHeader } from "./TriageDetailHeader";
import { TriageDetailMeta } from "./TriageDetailMeta";
import { rowScope } from "./triageRowFocus";
import { TriageDetailFileDialog } from "./TriageDetailFileDialog";
import { DLG_FIELD } from "./triageDialogStyles";
import { buildFixNowIntent, type FixNowIntent } from "./fixNowIntent";

interface TriageDetailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  item: TriageItem;
  /** Project name pill - only when the list mixes several projects. */
  projectLabel?: string;
  onActionComplete?: (kind: "promoted" | "dismissed" | "snoozed") => void;
  /**
   * iterate-2026-05-21 — invoked when the operator clicks Fix-now AND
   * the resolver returns an actionable intent. The parent owns the
   * NewIssueModal mount (lifecycle reasons — see file header). When
   * `onFixNow` is omitted (legacy callsites), the Fix-now button still
   * renders but clicks surface the "no-handler" message inline.
   */
  onFixNow?: (intent: FixNowIntent) => void;
  /**
   * FR-01.33 — invoked after a campaign-umbrella item's "Start Campaign"
   * (draft → active) succeeds, or immediately on "Go to board" (already
   * active). The parent (TriagePage) owns navigation + project-filter state
   * (router/useProjectFilter need page-level context — same parent-owns
   * pattern as `onFixNow`). When omitted the buttons still render but clicks
   * only flip status without navigating.
   */
  onNavigateToBoard?: () => void;
}

function flipErrorMessage(result: { status: number; body: unknown }, action: string): string {
  const body = result.body as { error?: string; message?: string };
  return body.message || `${action} failed (${result.status}): ${body.error}`;
}

export function TriageDetailModal({
  open,
  onOpenChange,
  projectId,
  item,
  projectLabel,
  onActionComplete,
  onFixNow,
  onNavigateToBoard,
}: TriageDetailModalProps) {
  const dismiss = useDismissTriageItem(projectId);
  const startCampaignMut = useStartCampaign(projectId);
  const projectActions = useProjectActions(projectId);
  const drift = useTriageDrift(projectId);
  const displayItem = useTriageDisplayItem(projectId, item);
  const openAction = useTriageAction();
  const writing = useTriageWritePending(projectId, item.id);
  const host = useDetailHost();
  // Registered here, not only by the frame: the file view replaces the frame.
  const register = host?.register;
  useEffect(() => register?.(), [register]);
  useForgetDraftsWith(amendDraftKeys(projectId, item.id));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [fixNowFailure, setFixNowFailure] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [openFilePath, setOpenFilePath] = useState<string | null>(null);
  const writeDisabled = drift.data?.write?.available === false;
  const writeDisabledReason = drift.data?.write?.reason ?? "Triage writing is unavailable.";

  useEffect(() => {
    setFixNowFailure(null);
    setStartError(null);
    setEditMode(false);
    setOpenFilePath(null);
  }, [item.id, open]);

  // FR-01.33 — campaign-umbrella branch. A triage item the producer linked to
  // a campaign carries `campaignSlug` (+ lifecycle status). draft/null → offer
  // "Start Campaign" (flip to active); active → "Go to board"; complete → no
  // CTA. The campaign CTA being shown demotes Fix-now to a secondary style.
  const campaignSlug = displayItem.campaignSlug ?? null;
  const campaignStatus = displayItem.campaignStatus ?? null;
  const isCampaignItem = Boolean(campaignSlug);
  // Fix-now is demoted to a secondary style whenever a campaign CTA competes
  // for primary attention (draft/active/legacy-null) — but NOT when the
  // campaign is complete (no CTA shown, so Fix-now keeps its primary style).
  const showCampaignCta = isCampaignItem && campaignStatus !== "complete";

  const onStartCampaign = async () => {
    if (!campaignSlug) return;
    setStartError(null);
    try {
      const result = await startCampaignMut.mutateAsync(campaignSlug);
      if (!result.ok) {
        setStartError(result.message || `Start campaign failed (${result.status}): ${result.error}`);
        return;
      }
      onNavigateToBoard?.();
      onOpenChange(false);
    } catch (err) {
      // Transport failure (server restarted mid-click / non-JSON body):
      // startCampaign's discriminated result only covers HTTP errors, so a
      // rejected fetch must be surfaced inline rather than becoming an
      // unhandled rejection (review MEDIUM #4).
      setStartError(
        `Start campaign failed — could not reach the server. ${String(err).slice(0, 120)}`,
      );
    }
  };

  const onGoToBoard = () => {
    onNavigateToBoard?.();
    onOpenChange(false);
  };

  const onFixNowClick = () => {
    setFixNowFailure(null);
    if (!onFixNow) {
      setFixNowFailure("Fix-now handler not wired on this page.");
      return;
    }
    const result = buildFixNowIntent(displayItem, projectActions.data, projectId);
    if (result.kind === "failed") {
      setFixNowFailure(result.message);
      return;
    }
    // Hand off to the parent BEFORE closing — the parent reads the
    // intent + sets its own NewIssueModal state. The close then unmounts
    // this dialog cleanly without affecting the parent-owned modal.
    onFixNow(result.intent);
    onOpenChange(false);
  };

  const alive = useAliveRef();
  const done = (kind: "dismissed" | "snoozed" | "promoted") => {
    onActionComplete?.(kind);
    if (alive.current) onOpenChange(false); // not the finding opened meanwhile
  };

  const onDismiss = async () => {
    if (writing) return;
    setError(null);
    try {
      const result = await dismiss.mutateAsync({ triageId: item.id, reason: reason.trim() || null });
      if (!result.ok) {
        setError(flipErrorMessage(result, "Dismiss"));
        return;
      }
      done("dismissed");
    } catch (err) {
      setError(`Dismiss failed — could not reach the server. ${String(err).slice(0, 120)}`);
    }
  };

  if (!open) return null;

  const body = (
    <>
      <TriageDetailHeader item={displayItem} projectId={projectId} projectLabel={projectLabel} editMode={editMode} />

      <TriageDetailMeta
        projectId={projectId}
        item={displayItem}
        editMode={editMode}
        onEditDone={() => setEditMode(false)}
        writesRouteToOutbox={drift.data?.writesRouteToOutbox}
        writeDisabled={writeDisabled}
        writeDisabledReason={writeDisabledReason}
        onOpenFile={setOpenFilePath}
      />

      {isCampaignItem && campaignSlug && (
        <div>
          <CampaignStartCta
            slug={campaignSlug}
            status={campaignStatus}
            isStarting={startCampaignMut.isPending}
            error={startError}
            onStart={onStartCampaign}
            onGoToBoard={onGoToBoard}
          />
        </div>
      )}

      {displayItem.status === "triage" && !editMode && (
        <>
          <div className="triage-detail-reason">
            {writeDisabled && (
              <div className="mb-3 p-2 text-xs text-warn bg-warn-tint border border-[var(--warn-line)] rounded" data-testid="triage-write-unavailable">
                {displayItem.sw ? writeDisabledReason : <>Triage actions are unavailable: {writeDisabledReason}</>}
              </div>
            )}
            {displayItem.sw !== "notice" && (
              <label className="block">
                <span className="text-xs font-medium text-[var(--color-text)]">Reason (optional, applies to Dismiss / Snooze)</span>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className={`mt-1 ${DLG_FIELD}`}
                  placeholder="out of scope this sprint"
                  data-testid="triage-action-reason"
                />
              </label>
            )}
            {error && (
              <div className="mt-3 p-2 text-xs text-err bg-err-tint border border-[var(--err-line)] rounded" role="alert" data-testid="triage-action-error">
                {error}
              </div>
            )}
            {fixNowFailure && (
              <div className="mt-3 p-2 text-xs text-err bg-err-tint border border-[var(--err-line)] rounded" role="alert" data-testid="triage-fix-now-failure">
                {fixNowFailure}
              </div>
            )}
          </div>
          <TriageDetailActions
            projectId={projectId}
            itemId={displayItem.id}
            reason={reason}
            fixNowSecondary={showCampaignCta}
            fixNowLoading={projectActions.isLoading}
            dismissing={dismiss.isPending || writing}
            writeDisabled={writeDisabled}
            writeDisabledReason={writeDisabledReason}
            onFixNow={onFixNowClick}
            sw={displayItem.sw}
            onDismiss={onDismiss}
            onPromote={() => setPromoteOpen(true)}
            onEdit={() => setEditMode(true)}
            onSnoozed={() => done("snoozed")}
            onForm={(kind, anchor) =>
              openAction({ kind, projectId, item: displayItem, reason, anchor, onDone: () => done(kind === "snooze" ? "snoozed" : "dismissed") })
            }
          />
        </>
      )}
    </>
  );

  return (
    <>
      {openFilePath ? (
        <TriageDetailFileDialog
          projectId={projectId}
          path={openFilePath}
          title={displayItem.title}
          returnFocus={`triage-item-${item.id}-title`}
          returnWithin={rowScope(projectId)}
          onOpenChange={onOpenChange}
          onCloseFile={() => setOpenFilePath(null)}
        >
          {body}
        </TriageDetailFileDialog>
      ) : (
        <DetailFrame
          heading="Finding"
          name={displayItem.title}
          testId="triage-detail-modal"
          returnFocus={`triage-item-${item.id}-title`}
          returnWithin={rowScope(projectId)}
          onClose={() => onOpenChange(false)}
        >
          {body}
        </DetailFrame>
      )}
      <PromoteModal
        open={promoteOpen}
        onOpenChange={setPromoteOpen}
        projectId={projectId}
        item={displayItem}
        writeDisabled={writeDisabled}
        writeDisabledReason={writeDisabledReason}
        onPromoted={() => done("promoted")}
      />
    </>
  );
}
