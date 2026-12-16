/*
 * Segmented <button role="radio"> pair for the autonomy selector. Shared by
 * NewIssueModal (pipeline/iterate always; task modal only for a phase with
 * `supports_autonomy`, per `useNewIssueFormDerived.ts`'s `showAutonomyToggle`)
 * and EditTaskModal (`useEditTaskForm.ts`, same visibility rule — see
 * iterate-2026-08-16-task-lifecycle-ux-fixes).
 *
 * Values:
 *   guided    — Claude pauses at every AskUser; user answers in terminal.
 *   autonomous — Claude runs through AskUser defaults without pausing.
 *
 * Controlled by the parent: default comes from `actions.defaults.autonomy`.
 *
 * The hint sits in one grid cell with an invisible copy of BOTH texts, so the
 * cell is as tall as the taller text at any width and switching
 * Guided↔Autonomous never reflows the modal (design check A2; it replaced the
 * fixed min-h-[50px] slot, which was too short once the text is 12px).
 */

import { CheckCircle, Gauge } from "lucide-react";

import { SegmentedControl } from "../common/SegmentedControl";

export type AutonomyValue = "guided" | "autonomous";

interface AutonomyToggleProps {
  value: AutonomyValue;
  onChange: (next: AutonomyValue) => void;
  /** Override the two-line hint text. Defaults to mockup-matching copy. */
  guidedHint?: React.ReactNode;
  autonomousHint?: React.ReactNode;
}

const DEFAULT_GUIDED_HINT = (
  <>
    <strong>Guided</strong>: Claude pauses at every AskUser — you answer in
    your terminal. Slower, full oversight.
  </>
);
const DEFAULT_AUTONOMOUS_HINT = (
  <>
    <strong>Autonomous</strong>: Claude runs through AskUser defaults without
    pausing. Fastest; good for well-scoped work you trust to its spec.
  </>
);

const AUTONOMY = [
  { value: "guided", label: <><Gauge size={12} aria-hidden /> Guided</>, testId: "autonomy-guided" },
  { value: "autonomous", label: <><CheckCircle size={12} aria-hidden /> Autonomous</>, testId: "autonomy-autonomous" },
] as const;

export function AutonomyToggle({
  value,
  onChange,
  guidedHint = DEFAULT_GUIDED_HINT,
  autonomousHint = DEFAULT_AUTONOMOUS_HINT,
}: AutonomyToggleProps) {
  const hint = value === "autonomous" ? autonomousHint : guidedHint;
  return (
    <div className="autonomy-field" data-testid="autonomy-toggle">
      <SegmentedControl<AutonomyValue> options={AUTONOMY} value={value} onChange={onChange} label="Autonomy" className="dialog-seg-track" />
      {/*
        Stable slot: both hints share one grid cell, the hidden one only
        reserves its height, so the cell is always as tall as the taller copy
        at ANY width and switching never moves the fields below (design check A2).
      */}
      <div className="grid text-[12px] leading-[1.5] text-[var(--color-muted,#6b7280)]">
        <div className="col-start-1 row-start-1" data-testid="autonomy-hint">
          {hint}
        </div>
        <div className="col-start-1 row-start-1 invisible grid" aria-hidden="true" data-testid="autonomy-hint-sizer">
          <div className="col-start-1 row-start-1">{guidedHint}</div>
          <div className="col-start-1 row-start-1">{autonomousHint}</div>
        </div>
      </div>
    </div>
  );
}
