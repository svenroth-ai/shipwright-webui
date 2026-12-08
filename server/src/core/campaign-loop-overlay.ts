/*
 * campaign-loop-overlay.ts — lay the loop-state snapshot over the campaigns the
 * route has read (after the events projection, which marks `delivered`).
 */

import { recomputeProgress } from "./campaign-progress.js";
import type { LoopRunState } from "./campaign-loop-state.js";
import type { Campaign } from "./campaign-store.js";

export function applyLoopOverlay(campaigns: Campaign[], loop: LoopRunState): void {
  for (const camp of campaigns) {
    // Per-step overlay (live board feedback): a live loop unit marks its step
    // in_progress on the board even before the producer writes status.json
    // in_progress (monorepo follow-up trg-9edbab4d). Only pending → in_progress.
    const running = loop.runningStepIdsBySlug.get(camp.slug);
    if (running) {
      for (const s of camp.steps) {
        if (s.status === "pending" && running.has(s.id)) s.status = "in_progress";
      }
    }
    // Attached-run guard (double-launch, FR-01.33): a live loop unit for the
    // slug OR any in_progress step. Computed BEFORE the holds below, so a dead
    // orchestrator's old hold never disables the launch buttons.
    camp.attachedRun =
      loop.attachedSlugs.has(camp.slug) ||
      camp.steps.some((s) => s.status === "in_progress");

    lowerUnmerged(camp, loop);
  }
}

/** The producer writes `complete` when a unit is BUILT; while the loop still
 *  holds it and nothing proves the merge, it is not done. */
function lowerUnmerged(camp: Campaign, loop: LoopRunState): void {
  const held = loop.heldBySlug.get(camp.slug);
  if (!held) return;
  const waiting = loop.awaitingMergeBySlug.get(camp.slug);
  const lowered = new Set<string>();
  for (const s of camp.steps) {
    const shown = held.get(s.id);
    if (!shown || s.delivered || s.status !== "complete") continue;
    s.status = shown;
    lowered.add(s.id);
  }
  if (lowered.size === 0 && !waiting) return;
  if (lowered.size > 0 && camp.status === "complete") camp.status = "active";
  // A unit waiting for its merge is not the next thing to launch, whatever the
  // planning files call it.
  recomputeProgress(
    camp,
    (s) => !waiting?.has(s.id) && !(lowered.has(s.id) && s.status === "in_progress"),
  );
}
