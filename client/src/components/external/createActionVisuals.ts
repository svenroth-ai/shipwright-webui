/*
 * The icon tile and sub-line of a create entry, shared by the desktop create
 * menu and the phone's Create sheet.
 *
 * Tiles follow the mockup .new-option-icon.{task,pipeline,iterate}. The
 * subtitle copy is locked there too; the mockup's code-literal hints are left
 * out because they leak implementation into the UI.
 */
import type { ComponentType } from "react";
import { CheckSquare, Flag, Plus, RotateCw, Workflow } from "lucide-react";

export interface ActionVisual {
  bg: string;
  fg: string;
  icon: ComponentType<{ size?: number }>;
  subtitle: string;
}

const ACTION_VISUALS: Record<string, ActionVisual> = {
  "new-task": {
    bg: "#FEF3C7", // amber-100
    fg: "#92400E", // amber-800 ≈ --color-warning-text
    icon: CheckSquare,
    subtitle: "Quick ad-hoc session — no pipeline, no copy-command.",
  },
  "new-pipeline": {
    bg: "#F3E8FF", // purple-100 ≈ --color-purple-bg
    fg: "#6B21A8", // purple-800 ≈ --color-purple-text
    icon: Workflow,
    subtitle: "Full SDLC from brief to deploy.",
  },
  "new-iterate": {
    bg: "#D1FAE5", // emerald-100 ≈ --color-success-bg
    fg: "#065F46", // emerald-800 ≈ --color-success-text
    icon: RotateCw,
    subtitle: "Change after the initial pipeline.",
  },
  "new-campaign": {
    bg: "#D1FAE5",
    fg: "#065F46",
    icon: Flag,
    subtitle: "Several changes, planned with you first.",
  },
  // Synthetic entry injected by TaskBoardPage when the active project's
  // run-config has a ready phase_task; routed to ContinuePipelineModal.
  "continue-pipeline": {
    bg: "#dbeafe", // blue-100
    fg: "#1e40af", // blue-800
    icon: RotateCw,
    subtitle: "Resume the next phase of an in-progress pipeline.",
  },
};

const DEFAULT_VISUAL: ActionVisual = {
  bg: "var(--color-muted-bg)",
  fg: "var(--color-muted)",
  icon: Plus,
  subtitle: "",
};

/** `campaign`: the built-in "New campaign"; a project's own action with that id keeps the neutral look. */
export function actionVisual(id: string, campaign?: boolean): ActionVisual {
  if (id === "new-campaign" && !campaign) return DEFAULT_VISUAL;
  return ACTION_VISUALS[id] ?? DEFAULT_VISUAL;
}
