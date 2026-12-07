/*
 * IntentReportDialog — page one of the dashboard as a view: the Ship's-Log
 * "Intent" entry (intent pyramid U9a). Radix Dialog (same pattern as
 * ComplianceDetailModal). Read-only: it shows the published intent report and
 * nothing is computed here, so every number is the report's own.
 *
 * Order: the grade line verbatim (its own contradiction text included), the
 * capability table, the scenario list, the requirements without a capability,
 * the summary. No acceptance-criteria text is unfolded.
 */

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { useIntentReport } from "../../hooks/useIntentReport";
import type { IntentReport } from "../../lib/intentReportApi";

function IntentBody({ report }: { report: IntentReport }) {
  const { grade, capabilities, scenarios, unassigned, summary } = report;
  return (
    <div data-testid="intent-report-body">
      <p
        className="text-sm font-semibold"
        data-testid="intent-grade-line"
        data-contradicts={grade.contradicts ? "true" : "false"}
      >
        {grade.line}
      </p>

      <h3 className="heading mt-5 mb-2">Capabilities</h3>
      {capabilities.length === 0 ? (
        <p className="doc-empty">No capabilities declared.</p>
      ) : (
        <table className="w-full text-sm" data-testid="intent-capabilities">
          <thead>
            <tr className="text-left text-[var(--color-muted)]">
              <th scope="col">Capability</th>
              <th scope="col">Scenarios proven</th>
              <th scope="col">Requirements covered</th>
              <th scope="col">Open gaps</th>
            </tr>
          </thead>
          <tbody>
            {capabilities.map((c, i) => (
              <tr key={`${c.id}-${i}`} data-testid={`intent-cap-${c.id}`}>
                <td>
                  <strong>{c.id}</strong> {c.name}
                </td>
                <td>
                  {c.scenariosProven} of {c.scenariosTotal}
                </td>
                <td>
                  {c.frsTested} of {c.frsTotal}
                </td>
                <td>{c.openGaps}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="heading mt-5 mb-2">Key scenarios</h3>
      {scenarios.length === 0 ? (
        <p className="doc-empty">No key scenarios declared.</p>
      ) : (
        <ul className="text-sm" data-testid="intent-scenarios">
          {scenarios.map((s, i) => (
            <li key={`${s.id}-${i}`} data-testid={`intent-scn-${s.id}`} data-proven={s.proven ? "true" : "false"}>
              <strong>{s.id}</strong> {s.text} {" - "}
              {s.proven ? "proven" : s.blocking.length > 0 ? `not proven yet (waiting on ${s.blocking.join(", ")})` : "not proven yet"}
            </li>
          ))}
        </ul>
      )}

      <h3 className="heading mt-5 mb-2">Without a capability</h3>
      <p className="text-sm" data-testid="intent-unassigned">
        {unassigned.frsTested} of {unassigned.frsTotal} requirements that belong to no capability are tested
        {unassigned.frs.length > 0 ? ` (${unassigned.frs.join(", ")})` : ""}.
      </p>

      <h3 className="heading mt-5 mb-2">Summary</h3>
      <p className="text-sm" data-testid="intent-summary">
        {summary.capabilitiesClear} of {summary.capabilities} capabilities have no open gap; {summary.scenariosProven} of{" "}
        {summary.scenarios} scenarios are proven; {summary.frsTested} of {summary.frs} requirements are tested.
        {summary.scenariosWithoutPath ? ` ${summary.scenariosWithoutPath} scenarios have no path yet.` : ""}
      </p>
    </div>
  );
}

function IntentState({ projectId }: { projectId: string }) {
  const { data, isLoading, isError } = useIntentReport(projectId);
  if (isLoading) return <p className="doc-empty">Loading…</p>;
  if (isError) return <p className="doc-empty">Could not load the intent report.</p>;
  if (!data) return <p className="doc-empty">Loading…</p>;
  switch (data.status) {
    case "ok":
      return <IntentBody report={data.report} />;
    case "newer":
      return (
        <p className="doc-empty" data-testid="intent-newer">
          This is a report from a newer Shipwright (version {data.reportVersion}). Update the Command Center to read it.
        </p>
      );
    case "invalid":
      return (
        <p className="doc-empty" data-testid="intent-invalid">
          The intent report could not be read ({data.reason}).
        </p>
      );
    default:
      return <p className="doc-empty">This project declares no intent.</p>;
  }
}

interface Props {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function IntentReportDialog({ projectId, open, onOpenChange }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 backdrop-blur-[4px] z-40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[760px] max-w-[min(92vw,var(--safe-w))] max-h-[85vh] overflow-y-auto bg-[var(--color-surface)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)]"
          data-testid="intent-report-dialog"
        >
          <div className="p-6">
            <div className="flex items-start justify-between mb-4">
              <Dialog.Title className="text-lg font-semibold">Intent</Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="w-8 h-8 flex items-center justify-center rounded-md text-[var(--color-muted)] hover:bg-[var(--color-muted-bg)] hover:text-[var(--color-text)] transition-colors"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </Dialog.Close>
            </div>
            <div className="border-t border-[var(--color-border)] pt-4">
              <IntentState projectId={projectId} />
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
