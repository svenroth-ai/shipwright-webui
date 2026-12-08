/*
 * TriageItemRow — one triage item as a row inside a project lane
 * (iterate-2026-11-12-triage-lanes-rows; the shared RowCard since FR-01.38,
 * the same row the Inbox uses). With a mouse the action buttons appear on hover
 * or focus in a fixed, otherwise empty zone (a narrow row has a three-dot
 * button); a phone or tablet has the three-dot button and a swipe, which only
 * shows buttons. The meta cluster is the round severity number (with its word on
 * a phone), the copyable id and the age. The explanation lives in the details,
 * not here.
 *
 * Text is plain (no markdown, no dangerouslySetInnerHTML — ADR-100). The lane
 * is dark glass, so text uses explicit white tints rather than `--body` /
 * `--muted`, which flip under `.on-photo`.
 */

import { memo } from "react";

import { useSnoozePending } from "../../hooks/useSnoozePending";
import { useTriageTaskLinks } from "../../hooks/useTriageTaskLinks";
import { useWidthClass } from "../../hooks/useWidthClass";
import type { TriageItem } from "../../lib/triageApi";
import { sourceLabel } from "../../lib/triageHelpText";
import { taskLinkKey } from "../../lib/triageTaskLinks";
import { RowCard } from "../common/RowCard";
import { ReturnedBadge } from "./TriageBadgeUI";
import { TriageCardActions } from "./TriageCardActions";
import { TriageIdCopy } from "./TriageIdCopy";
import { PromoteModal } from "./PromoteModal";
import { SeverityNumber, SEVERITY_WORD } from "./TriageSeverityNumber";
import { TriageTaskBox } from "./TriageTaskBox";
import { useTriageCardActions } from "./useTriageCardActions";
import { triageRowActions } from "./triageRowActions";
import { useTriageAction } from "./triageActionContext";
import type { FixNowIntent } from "./fixNowIntent";

interface Props {
  projectId: string;
  item: TriageItem;
  /** Shown when the list is not grouped by project and several projects exist. */
  projectLabel?: string;
  /** True while this entry's details are open. */
  selected?: boolean;
  onOpen: () => void;
  onFixNow: (projectId: string, intent: FixNowIntent) => void;
  onNavigateToBoard: (projectId: string) => void;
}

/** Best-effort relative time of the original append; raw ISO on parse failure. */
export function formatRelative(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const deltaSec = Math.floor((Date.now() - t) / 1000);
  if (deltaSec < 60) return `${deltaSec}s ago`;
  if (deltaSec < 3600) return `${Math.floor(deltaSec / 60)}m ago`;
  if (deltaSec < 86_400) return `${Math.floor(deltaSec / 3600)}h ago`;
  return `${Math.floor(deltaSec / 86_400)}d ago`;
}

function TriageItemRowImpl({
  projectId,
  item,
  projectLabel,
  selected = false,
  onOpen,
  onFixNow,
  onNavigateToBoard,
}: Props) {
  const a = useTriageCardActions({ projectId, item, onFixNow, onNavigateToBoard });
  const openAction = useTriageAction();
  const open = item.status === "triage";
  const snoozing = useSnoozePending(projectId);
  const task = useTriageTaskLinks().get(taskLinkKey(projectId, item.id));
  const phone = useWidthClass() === "compact";
  const { actions, leading, trailing } = triageRowActions({ projectId, item, task, a, snoozing, openAction });

  return (
    <>
      <RowCard
        idPrefix="triage-row"
        rowKey={item.id}
        testId={`triage-item-${item.id}`}
        className="triage-row"
        selected={selected}
        onOpen={onOpen}
        menuLabel={`Actions for ${item.title}`}
        actions={actions}
        leading={leading}
        trailing={trailing}
        noMenu={!open}
        zone={open ? <TriageCardActions projectId={projectId} item={item} a={a} snoozing={snoozing} task={task} /> : null}
        main={
          <>
            <div className="rowc-head triage-row-head">
              {item.revisitDue && <ReturnedBadge />}
              {projectLabel && !phone && (
                <span className="triage-row-project" data-testid={`triage-item-${item.id}-project`}>
                  {projectLabel}
                </span>
              )}
              <h3 className="rowc-title triage-row-title">
                <button type="button" onClick={onOpen} data-nav-item data-testid={`triage-item-${item.id}-title`} className="inbox-row-title">
                  <span className="triage-row-clamp">{item.title}</span>
                </button>
              </h3>
            </div>
            {phone && (
              <p className="rowc-excerpt triage-row-sub">
                {sourceLabel(item.source)}
                {projectLabel && (
                  <>
                    {" · "}
                    <span data-testid={`triage-item-${item.id}-project`}>{projectLabel}</span>
                  </>
                )}
              </p>
            )}
            {!open && (
              <p className="triage-row-note" data-testid={`triage-deferred-item-${item.id}-revisit`}>
                {item.revisitAt ? `Parked — returns on ${item.revisitAt}` : "Parked — no revisit date set"}
              </p>
            )}
            {open && task && <TriageTaskBox itemId={item.id} task={task} />}
          </>
        }
        meta={
          <>
            <span className="triage-row-sev">
              <SeverityNumber severity={item.severity} />
              {phone && (
                <span className="triage-row-sevword" aria-hidden="true">
                  {SEVERITY_WORD[item.severity]}
                </span>
              )}
            </span>
            <TriageIdCopy id={item.id} />
            <span className="rowc-age triage-row-ts" title={item.originalTs} data-testid={`triage-item-${item.id}-relative-ts`}>
              {formatRelative(item.originalTs)}
            </span>
          </>
        }
        foot={
          a.error ? (
            <div className="triage-row-error" role="alert" data-testid={`triage-card-error-${item.id}`}>
              {a.error}
            </div>
          ) : null
        }
      />
      {/* Sibling of the row, not a child: a portaled dialog bubbles React
          events up the React tree, and the row's click opens the detail. */}
      {a.promoteOpen && (
        <PromoteModal
          open={a.promoteOpen}
          onOpenChange={a.setPromoteOpen}
          projectId={projectId}
          item={item}
          writeDisabled={a.writeDisabled}
          writeDisabledReason={a.writeDisabledReason}
          onPromoted={() => a.setPromoteOpen(false)}
        />
      )}
    </>
  );
}

export const TriageItemRow = memo(TriageItemRowImpl);
