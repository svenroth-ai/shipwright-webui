/*
 * How one phase of a pipeline shows its state (MasterTaskCard). A mouse keeps
 * the coloured square and the tinted label; phone and tablet show a state icon
 * and a quiet word (styles/touch-elements.css, `.sw-phase-*`).
 */
import { CheckCircle2, Circle, Play, XCircle, Zap, type LucideIcon } from "lucide-react";

import type { PhaseTaskStatus } from "../../lib/run-config-v2";

const PHASE_DOT_COLOR: Record<string, string> = {
  project: "#6366f1",
  design: "#ec4899",
  plan: "#8b5cf6",
  build: "#059669",
  test: "#0ea5e9",
  security: "#dc2626",
  changelog: "#f59e0b",
  deploy: "#1e40af",
};

const STATUS_ICON: Record<PhaseTaskStatus, { icon: LucideIcon; color: string }> = {
  backlog: { icon: Circle, color: "var(--color-muted)" },
  awaiting_launch: { icon: Play, color: "var(--color-primary)" },
  in_progress: { icon: Zap, color: "var(--color-warning-text)" },
  done: { icon: CheckCircle2, color: "var(--ok)" },
  failed: { icon: XCircle, color: "var(--err)" },
  skipped: { icon: Circle, color: "var(--color-muted)" },
};

export function PhaseLead({ phase, status }: { phase: string; status: PhaseTaskStatus }) {
  const { icon: Icon, color } = STATUS_ICON[status];
  return (
    <>
      <span
        aria-hidden
        className="sw-phase-dot inline-block h-[10px] w-[10px] flex-shrink-0 rounded-[3px]"
        style={{ background: PHASE_DOT_COLOR[phase] ?? "#9ca3af" }}
      />
      <Icon size={16} aria-hidden="true" className="sw-phase-icon hidden shrink-0" style={{ color }} />
    </>
  );
}

const PHASE_TASK_STATUS_PALETTE: Record<PhaseTaskStatus, { bg: string; fg: string }> = {
  backlog: { bg: "#ede8e1", fg: "#6b7280" },
  awaiting_launch: { bg: "#fef3c7", fg: "#78350f" },
  in_progress: { bg: "#dbeafe", fg: "#1e40af" },
  done: { bg: "#d1fae5", fg: "#065f46" },
  failed: { bg: "#fee2e2", fg: "#991b1b" },
  skipped: { bg: "#e5e7eb", fg: "#374151" },
};

export function PhaseTaskBadge({ status }: { status: PhaseTaskStatus }) {
  const palette = PHASE_TASK_STATUS_PALETTE[status];
  return (
    <span
      className="sw-phase-state rounded-[4px] px-1.5 py-0.5 text-[12px] font-medium uppercase tracking-wide"
      style={{ background: palette.bg, color: palette.fg }}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}
