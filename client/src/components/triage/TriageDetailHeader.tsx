/*
 * TriageDetailHeader.tsx — the same pill row the card shows, the title, the
 * copyable id and the age. The frame around it (DetailFrame, FR-01.38) brings
 * the "Finding" heading and the close button.
 *
 * While `editMode` is true the visible title and the severity pill are hidden
 * (the form below has an editable title and severity).
 */

import type { TriageItem } from "../../lib/triageApi";
import { StatusBadge } from "./TriageBadgeUI";
import { TriageIdCopy } from "./TriageIdCopy";
import { formatRelative } from "./TriageItemRow";
import { TriagePills } from "./TriagePills";

interface TriageDetailHeaderProps {
  item: TriageItem;
  projectId: string;
  projectLabel?: string;
  editMode: boolean;
}

export function TriageDetailHeader({ item, projectId, projectLabel, editMode }: TriageDetailHeaderProps) {
  return (
    <div className="triage-detail-hero">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <TriagePills item={item} projectId={projectId} projectLabel={projectLabel} hideSeverity={editMode} />
        {item.status !== "triage" && <StatusBadge status={item.status} />}
      </div>
      <h3 className={editMode ? "sr-only" : "detail-title"}>{item.title}</h3>
      <p className="triage-detail-id">
        <TriageIdCopy id={item.id} testIdBase={`triage-detail-${item.id}`} />
        <span title={item.originalTs}>Found {formatRelative(item.originalTs)}</span>
      </p>
      {item.amendedBy && (
        <p className="triage-detail-prov" data-testid="triage-amend-provenance">
          Last edited by {item.amendedBy} · {item.amendedAt}
        </p>
      )}
    </div>
  );
}
