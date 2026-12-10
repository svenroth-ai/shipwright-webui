/*
 * TriageAmendForm.tsx — inline Edit (Amend) form for the Triage Detail
 * modal (iterate-2026-08-08-triage-amend-reader, AC7-AC9). Toggled by a
 * pencil icon-button in the modal header (see TriageDetailModal); swaps
 * the title/severity/detail READ display for this form in place.
 *
 * Delta-only: only the fields the operator actually changed are sent
 * (`buildDelta`) — an untouched field is omitted from the request body,
 * mirroring the server's `amend` event semantics (never a full rewrite).
 * `buildDelta` diffs against `initialItem`, a snapshot frozen at MOUNT
 * (`useState(item)`'s initializer runs once) — never the live `item` prop.
 * `item` keeps refreshing via `useTriageDisplayItem`'s poll while this form
 * is open; diffing against it would compare a stale local field (seeded once)
 * to a value that moved underneath the operator, silently re-sending an
 * untouched field as a revert of whatever changed it in the meantime
 * (doubt-review finding, iterate-2026-08-08-triage-amend-reader).
 *
 * AC9: when the write would land on the TRACKED store (HEAD is not the
 * project's default branch), the disclosure banner shows BEFORE the
 * operator can submit — `writesRouteToOutbox` is undefined (unknown,
 * degraded read / older server) or `false` both trigger it; only an
 * explicit `true` suppresses it.
 */

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import type { TriageItem, TriageSeverity } from "../../lib/triageApi";
import { useAmendTriageItem } from "../../hooks/useTriage";
import { useTriageWritePending } from "../../hooks/useSnoozePending";
import { useDraft } from "../../lib/useDraft";

const SEVERITY_VALUES: TriageSeverity[] = ["critical", "high", "medium", "low", "info"];

interface TriageAmendFormProps {
  projectId: string;
  item: TriageItem;
  /** From the origin drift signal — see TriageOrigin.writesRouteToOutbox. */
  writesRouteToOutbox: boolean | undefined;
  /** The installed Python CLI is unavailable, so no safe write path exists. */
  writeDisabled?: boolean;
  writeDisabledReason?: string;
  onCancel: () => void;
  onSaved: () => void;
}

/**
 * What was typed is kept outside the form (`useDraft`): turning a tablet moves
 * the details between the side panel and the sheet, which rebuilds the form.
 */
export function amendDraftKeys(projectId: string, itemId: string): string[] {
  return ["base", "title", "detail", "severity"].map((f) => `triage-amend:${projectId}:${itemId}:${f}`);
}

interface AmendDelta {
  title?: string;
  detail?: string;
  severity?: TriageSeverity;
}

function buildDelta(
  item: TriageItem,
  title: string,
  detail: string,
  severity: TriageSeverity,
): AmendDelta {
  const delta: AmendDelta = {};
  if (title !== item.title) delta.title = title.trim();
  if (detail !== item.detail) delta.detail = detail;
  if (severity !== item.severity) delta.severity = severity;
  return delta;
}

export function TriageAmendForm({
  projectId,
  item,
  writesRouteToOutbox,
  writeDisabled = false,
  writeDisabledReason,
  onCancel,
  onSaved,
}: TriageAmendFormProps) {
  const amend = useAmendTriageItem(projectId);
  const [baseKey, titleKey, detailKey, severityKey] = amendDraftKeys(projectId, item.id);
  const [base, setBase] = useDraft<string | null>(baseKey, null);
  const [titleDraft, setTitle] = useDraft<string | null>(titleKey, null);
  const [detailDraft, setDetail] = useDraft<string | null>(detailKey, null);
  const [severityDraft, setSeverity] = useDraft<TriageSeverity | null>(severityKey, null);
  const [atMount] = useState(item);
  const initialItem: TriageItem = base ? { ...atMount, ...(JSON.parse(base) as AmendDelta) } : atMount;
  useEffect(() => {
    if (base === null) setBase(JSON.stringify({ title: atMount.title, detail: atMount.detail, severity: atMount.severity }));
  }, [base, setBase, atMount]);
  const title = titleDraft ?? initialItem.title;
  const detail = detailDraft ?? initialItem.detail;
  const severity = severityDraft ?? initialItem.severity;
  const pending = useTriageWritePending(projectId, item.id);
  const forget = () => {
    setBase(null);
    setTitle(null);
    setDetail(null);
    setSeverity(null);
  };
  const cancel = () => {
    forget();
    onCancel();
  };
  const [error, setError] = useState<string | null>(null);

  const discloseTrackedWrite = writesRouteToOutbox !== true;

  const onSave = async () => {
    setError(null);
    if (writeDisabled || pending) return;
    const delta = buildDelta(initialItem, title, detail, severity);
    if (Object.keys(delta).length === 0) {
      // Nothing actually changed — Save behaves like Cancel rather than
      // round-tripping a contentless amend the server would 400 on.
      cancel();
      return;
    }
    try {
      const result = await amend.mutateAsync({ triageId: item.id, ...delta });
      if (!result.ok) {
        const body = result.body as { error?: string; message?: string };
        setError(body.message || `Save failed (${result.status}): ${body.error}`);
        return;
      }
      forget();
      onSaved();
    } catch (err) {
      // Transport failure (server restarted mid-click / non-JSON body):
      // amendTriageItem's discriminated result only covers HTTP errors, so a
      // rejected fetch must be surfaced inline rather than becoming an
      // unhandled rejection that leaves the form open with no feedback
      // (external code-review finding, iterate-2026-08-08-triage-amend-reader
      // — same pattern as TriageDetailModal's onStartCampaign).
      setError(`Save failed — could not reach the server. ${String(err).slice(0, 120)}`);
    }
  };

  return (
    <div className="space-y-3" data-testid="triage-amend-form">
      <label className="block">
        <span className="text-xs font-medium text-[var(--color-text)]">Title</span>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="mt-1 w-full px-2 py-1.5 text-sm border border-[var(--color-border)] rounded pointer-coarse:h-11 pointer-coarse:text-base"
          data-testid="triage-amend-title"
        />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-[var(--color-text)]">Severity</span>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value as TriageSeverity)}
          className="sw-select mt-1 w-full px-2 py-1.5 text-sm border border-[var(--color-border)] rounded bg-[var(--color-surface)] pointer-coarse:h-11 pointer-coarse:text-base"
          data-testid="triage-amend-severity"
        >
          {SEVERITY_VALUES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-medium text-[var(--color-text)]">Detail</span>
        <textarea
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          rows={4}
          className="mt-1 w-full px-2 py-1.5 text-sm border border-[var(--color-border)] rounded whitespace-pre-wrap pointer-coarse:text-base"
          data-testid="triage-amend-detail"
        />
      </label>

      {discloseTrackedWrite && (
        <div
          className="p-2 text-xs text-[var(--color-text)] bg-[var(--color-muted-bg)] border border-[var(--color-border)] rounded"
          data-testid="triage-amend-tracked-disclosure"
        >
          This edit will be written straight to the project's tracked triage
          log (not the delivery outbox), because the checkout isn't currently
          on the default branch. It will show up as an uncommitted file
          change.
        </div>
      )}
      {writeDisabled && (
        <div
          className="p-2 text-xs text-warn bg-warn-tint border border-[var(--warn-line)] rounded"
          data-testid="triage-amend-unavailable"
        >
          Save is unavailable: {writeDisabledReason ?? "Triage writing is unavailable."}
        </div>
      )}
      {error && (
        <div
          className="p-2 text-xs text-err bg-err-tint border border-[var(--err-line)] rounded"
          data-testid="triage-amend-error"
        >
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2.5">
        <button
          type="button"
          onClick={cancel}
          disabled={amend.isPending}
          className="pointer-coarse:h-11 h-9 px-4 text-sm font-medium rounded-[var(--radius-button)] border-[1.5px] border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-muted-bg)] transition-colors disabled:opacity-50"
          data-testid="triage-amend-cancel"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={writeDisabled || amend.isPending || pending || !title.trim()}
          title={writeDisabled ? writeDisabledReason : undefined}
          className="pointer-coarse:h-11 h-9 px-4 text-sm font-medium rounded-[var(--radius-button)] bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)] transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          data-testid="triage-amend-save"
        >
          {amend.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Save
        </button>
      </div>
    </div>
  );
}
