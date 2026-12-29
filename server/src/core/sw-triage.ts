/*
 * The open findings of a Shipwright 2.0 status export as rows of the existing
 * Triage list. Read only. The export names no severity, kind, domain or
 * complexity, so those stay empty.
 */
import type { TriageItem } from "../types/triage.js";
import type { SwSnapshot } from "./sw-status-reader.js";

export const SW_READ_ONLY_REASON = "Shipwright 2.0 findings can only be read here.";

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

type Row = Pick<TriageItem, "id" | "title" | "detail" | "source" | "status"> &
  Partial<Pick<TriageItem, "ts" | "revisitAt" | "revisitDue">>;

function row({ ts = new Date().toISOString(), revisitAt = null, revisitDue = false, ...rest }: Row): TriageItem {
  return {
    ...rest,
    ts,
    originalTs: ts,
    severity: "" as TriageItem["severity"],
    kind: "" as TriageItem["kind"],
    suggestedPriority: "" as TriageItem["suggestedPriority"],
    suggestedDomain: "",
    evidencePath: null,
    runId: null,
    commit: null,
    dedupKey: null,
    statusBy: null,
    statusReason: null,
    fixRef: null,
    promotedTaskId: null,
    pendingDelivery: false,
    revisitAt,
    revisitDue,
    amendedBy: null,
    amendedAt: null,
  };
}

function finding(value: unknown, index: number, evaluated: string | null): TriageItem {
  const f = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const file = text(f.file);
  const id = text(f.id);
  if (file || !id || !text(f.title)) {
    const name = file ?? id ?? `entry ${index + 1}`;
    return row({
      id: `unreadable:${name}`,
      title: `Unreadable record: ${name}`,
      detail: text(f.unavailable) ?? "The record is not in the expected shape.",
      source: "record",
      status: "triage",
    });
  }
  const parked = f.state === "deferred";
  const owner = text(f.owner);
  const lines = [
    text(f.location) && `Location: ${text(f.location)}`,
    text(f.rule) && `Rule: ${text(f.rule)}`,
    f.needs_decision === true && "Needs a decision.",
    f.state === "in_work" && (owner ? `In work: ${owner}` : "In work."),
  ];
  const seen = text(f.first_seen) ?? (evaluated ? `${evaluated}T00:00:00Z` : undefined);
  return row({
    id,
    title: text(f.title) as string,
    detail: lines.filter(Boolean).join("\n"),
    source: text(f.source) ?? "unknown",
    status: parked ? "snoozed" : "triage",
    ts: seen,
    revisitAt: parked ? text(f.return_date) : null,
    revisitDue: parked && f.due === true,
  });
}

/** The findings of the last good read; nothing while there is none. */
export function swFindings(snapshot: SwSnapshot): TriageItem[] {
  const status = snapshot.status;
  const entries = Array.isArray(status?.open_findings) ? status.open_findings : [];
  const evaluated = text(status?.findings_evaluated_on);
  return entries.map((value, i) => finding(value, i, evaluated));
}

/** The list: the findings, plus one row that says why they are missing or stale. */
export function swTriageList(snapshot: SwSnapshot): TriageItem[] {
  const notice = (title: string, detail: string) =>
    row({ id: "sw:status", title, detail, source: "status", status: "triage" });
  const rows = swFindings(snapshot);
  if (snapshot.error) return [notice("Shipwright 2.0 status cannot be read", snapshot.error), ...rows];
  if (!snapshot.status) return [notice("Reading the Shipwright 2.0 status…", ""), ...rows];
  return rows;
}
