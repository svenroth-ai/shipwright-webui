/*
 * TriageCardActions — the action buttons of an OPEN triage row
 * (iterate-2026-11-08-triage-page-redesign, extended by
 * iterate-2026-11-09-triage-fixnow-task; shown in a Triage row since
 * iterate-2026-11-12-triage-lanes-rows). Without a linked task: main action
 * (Fix now / Start campaign / Go to board), Promote, Snooze, a Dismiss cross
 * that asks for an optional reason first, and the edit pencil last. With a
 * linked Fix-now task: Resolve (same reason popup), the cross and the pencil.
 */

import { Loader2 } from "lucide-react";

import type { ExternalTask } from "../../lib/externalApi";
import type { TriageItem } from "../../lib/triageApi";
import { TriageDismissPopover } from "./TriageDismissPopover";
import { TriageQuickEdit } from "./TriageQuickEdit";
import { TriageSnoozeMenu } from "./TriageSnoozeMenu";
import type { useTriageCardActions } from "./useTriageCardActions";

/* The Inbox's row buttons (styles/row-card.css): quiet fill, the main one light. */
const PRIMARY_BTN = "inbox-row-btn is-primary";
const SECONDARY_BTN = "inbox-row-btn";

interface Props {
  projectId: string;
  item: TriageItem;
  a: ReturnType<typeof useTriageCardActions>;
  /** A write for this item is on its way. */
  writing: boolean;
  /** The item's live Fix-now task, when it has one. */
  task?: ExternalTask;
  onPromote: () => void;
}

export function TriageCardActions({ projectId, item, a, writing, task, onPromote }: Props) {
  const blocked = a.writeDisabled || a.dismissing || writing;
  const blockedTitle = a.writeDisabled ? a.writeDisabledReason : undefined;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-nowrap items-center justify-end gap-2">
        {task ? (
          <TriageDismissPopover
            itemId={item.id}
            label="Resolve"
            defaultReason={`Resolved via task: ${task.title}`.slice(0, 500)}
            pending={a.dismissing}
            onConfirm={a.dismiss}
            trigger={
              <button
                type="button"
                disabled={blocked}
                title={blockedTitle}
                className={SECONDARY_BTN}
                data-testid={`triage-card-resolve-${item.id}`}
              >
                Resolve
              </button>
            }
          />
        ) : (
          <>
            {a.showCampaignCta && a.campaignStatus === "active" ? (
              <button type="button" onClick={a.goToBoard} className={PRIMARY_BTN} data-testid={`triage-card-go-to-board-${item.id}`}>
                Go to board →
              </button>
            ) : a.showCampaignCta ? (
              <button
                type="button"
                onClick={() => void a.startCampaign()}
                disabled={a.startingCampaign || a.writeDisabled}
                title={blockedTitle}
                className={PRIMARY_BTN}
                data-testid={`triage-card-start-campaign-${item.id}`}
              >
                {a.startingCampaign && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Start campaign
              </button>
            ) : (
              <button
                type="button"
                onClick={a.fixNow}
                // 2.0: a change is not started from here yet.
                disabled={a.fixNowLoading || item.sw !== undefined}
                className={PRIMARY_BTN}
                data-testid={`triage-card-fix-now-${item.id}`}
              >
                {a.fixNowLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Fix now
              </button>
            )}
            <button
              type="button"
              onClick={onPromote}
              disabled={a.writeDisabled}
              title={blockedTitle}
              className={SECONDARY_BTN}
              data-testid={`triage-card-promote-${item.id}`}
            >
              Promote
            </button>
            <TriageSnoozeMenu
              projectId={projectId}
              itemId={item.id}
              disabled={a.writeDisabled || a.dismissing}
              disabledReason={a.writeDisabledReason}
              buttonClassName={SECONDARY_BTN}
            />
          </>
        )}
        <TriageDismissPopover
          itemId={item.id}
          label="Dismiss"
          pending={a.dismissing}
          onConfirm={a.dismiss}
          trigger={
            <button
              type="button"
              disabled={blocked}
              title={a.writeDisabled ? a.writeDisabledReason : "Dismiss"}
              aria-busy={a.dismissing}
              className={SECONDARY_BTN}
              data-testid={`triage-card-dismiss-${item.id}`}
            >
              {a.dismissing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Dismiss
            </button>
          }
        />
        <TriageQuickEdit projectId={projectId} item={item} iconOnly />
      </div>
    </div>
  );
}
