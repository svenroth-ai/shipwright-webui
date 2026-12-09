/*
 * TriageTiles — the summary pills above the list: Open, Critical + High,
 * In progress (items with a Fix-now task, iterate-2026-11-09-triage-fixnow-task)
 * and Parked. They act as quick filters: "Critical + High" and "In progress"
 * narrow the list (a removable chip says so), "Parked" flips the Show-parked
 * switch. One row of the shared PillRow (FR-01.38): it scrolls sideways on a
 * phone or tablet, the status notices (children) follow the pills and the
 * severity key ends the row while it fits (else the page puts a "?" button in
 * the header). A phone names the severity on each row and has no key.
 */

import type { ReactNode } from "react";

import { useSummaryFit } from "../../hooks/useSummaryFit";
import { useWidthClass } from "../../hooks/useWidthClass";
import { PillRow } from "../common/PillRow";
import { SeverityLegend } from "./TriageSeverityNumber";

export type TriageTile = "open" | "attn" | "prog" | "parked";

interface Props {
  open: number | null;
  attention: number | null;
  inProgress: number | null;
  parked: number | null;
  selected: TriageTile | null;
  showParked: boolean;
  onSelect: (tile: TriageTile) => void;
  /** Told whether the severity key fits on the pill line. */
  onLegendFit?: (fits: boolean) => void;
  /** Status notices that sit in the same row, after the pills. */
  children?: ReactNode;
}

export function TriageTiles({ open, attention, inProgress, parked, selected, showParked, onSelect, onLegendFit, children }: Props) {
  const phone = useWidthClass() === "compact";
  const { ref, legendFits, fade } = useSummaryFit(onLegendFit);
  const tiles = [
    { id: "open" as const, label: "Open", count: open },
    { id: "attn" as const, label: "Critical + High", count: attention },
    { id: "prog" as const, label: "In progress", count: inProgress },
    { id: "parked" as const, label: "Parked", count: parked },
  ];
  const pressed = (id: TriageTile) => (id === "open" ? selected === null : id === "parked" ? showParked : selected === id);
  return (
    <div ref={ref} className="triage-summary" data-testid="triage-summary" data-fade={fade ? "true" : undefined}>
      <PillRow<TriageTile>
        pills={tiles}
        active="open"
        isPressed={pressed}
        onPress={onSelect}
        label="Triage summary"
        testId="triage-tiles"
        pillTestId={(id) => `triage-tile-${id}`}
        className="triage-pills"
        pillClassName="triage-tile"
      >
        {children}
      </PillRow>
      {!phone && legendFits && (
        <div className="triage-summary-key">
          <SeverityLegend />
        </div>
      )}
    </div>
  );
}
