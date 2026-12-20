/*
 * missionMiddle - the ONE decision for the middle column of the Mission tab (FR-01.86, E-9, R-11).
 * Pure. The chat shows only for a task shown as a chat on a non-phone layout; while the view is
 * still pending or the design-gate answer is still loading the feed stays (so the chat never
 * flashes before a design-gate card); a design gate keeps its card.
 */
import type { TaskView } from "../../../lib/taskViewMode";

export type MissionMiddle = "chat" | "feed" | "designgate";

export function missionMiddle(input: { view: TaskView; isDesignGate: boolean; gateLoading: boolean; phone: boolean }): MissionMiddle {
  if (input.isDesignGate) return "designgate";
  if (input.view !== "chat" || input.phone || input.gateLoading) return "feed";
  return "chat";
}
