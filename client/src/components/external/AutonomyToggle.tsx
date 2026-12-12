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
 * Iterate 3.7c-3 — the hint block is wrapped in a fixed-height slot
 * (min-h-[50px]) so switching Guided↔Autonomous does not reflow the
 * modal. Autonomous copy is the taller of the two (3 wrapped lines at
 * 11px / 1.5 line-height ≈ 49.5 px in the default 540/580-px modal
 * widths); Guided fits inside the same slot without growing it.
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
        Fixed-height slot: 50 px holds the taller Autonomous copy (3 lines)
        and leaves Guided's 2 lines top-aligned so the modal does not shift
        vertically when the user toggles. Iterate 3.7c-3.
      */}
      <div
        className="flex-1 min-h-[50px] text-[12px] leading-[1.5] text-[var(--color-muted,#6b7280)]"
        data-testid="autonomy-hint"
      >
        {hint}
      </div>
    </div>
  );
}
