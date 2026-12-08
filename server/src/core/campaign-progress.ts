/*
 * campaign-progress.ts — the ONE rule for `done` / `total` / `nextPending`,
 * recomputed whenever a reader or overlay changes step statuses.
 */

import type { Campaign, CampaignStep } from "./campaign-types.js";

/** `isNext` narrows which unfinished step is offered as the next one to launch. */
export function recomputeProgress(c: Campaign, isNext: (s: CampaignStep) => boolean = () => true): void {
  c.done = c.steps.filter((s) => s.status === "complete").length;
  c.total = c.steps.length;
  const next = c.steps.find((s) => s.status !== "complete" && isNext(s));
  c.nextPending = next ? { id: next.id, specPath: next.specPath } : null;
}
