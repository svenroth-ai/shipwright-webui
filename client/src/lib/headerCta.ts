/*
 * headerCta.ts — which primary action the task header offers.
 */
import type { ExternalTask } from "./externalApi";
import { hasLaunchedBefore } from "./taskLifecycle";
import { workSessionRunning } from "./workSession";

export type CtaMode = "launch" | "resume" | "terminal" | "none";

// FR-01.01 AC-6: a draft task that's already run must Resume, not Launch —
// `claude --session-id` against an already-used session is rejected.
// A chat has no Resume: writing a message resumes the session (FR-01.86 unit 3).
export function ctaFor(task: Pick<ExternalTask, "state" | "firstJsonlObservedAt" | "assistantWorkSession">, chat = false): CtaMode {
  if (workSessionRunning(task)) return "terminal";
  if (task.state === "draft") return hasLaunchedBefore(task) ? (chat ? "none" : "resume") : "launch";
  if (task.state === "idle" || task.state === "active") return chat ? "none" : "resume";
  return "none";
}
