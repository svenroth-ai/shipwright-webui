import type { Hono } from "hono";

import { readLeadwrightState } from "../core/leadwright-state-reader.js";
import { orgFileReadCore, type OrgFileReadDeps } from "../external/org/file-read.js";
import { decisionKeyOf } from "../external/org/proposed-decision-key.js";
import { pluginReviewKind } from "../external/org/plugin-review.js";
import { pendingLearningPresentation } from "../external/org/pending-learning-presentation.js";
import { parseProposedEntriesDetailed } from "../external/org/proposed-entry-format.js";

export function registerPendingLearningsRoute(app: Hono, deps: OrgFileReadDeps): void {
  app.get("/api/org/decisions/pending-learnings", (c) => {
    c.header("Cache-Control", "no-store");
    const read = readLeadwrightState(deps.leadsRoot);
    if (!read.ok) {
      if (read.reason === "absent") return c.json({ blocks: [], ambiguous: 0 }, 200);
      return c.json({ error: "pending_learnings_unavailable" }, 503);
    }
    const file = orgFileReadCore(deps, "decisions-proposed.md");
    if (file.kind === "json") {
      if (file.status === 404) return c.json({ blocks: [], ambiguous: 0 }, 200);
      return c.json({ error: "pending_learnings_unavailable" }, 503);
    }

    const {entries,skipped} = parseProposedEntriesDetailed(file.body.toString("utf8"));
    const counts = new Map<string, number>();
    const pair = (entry: (typeof entries)[number]) => entry.timestamp + "|" + entry.leadId;
    for (const entry of entries) counts.set(pair(entry), (counts.get(pair(entry)) ?? 0) + 1);
    const ambiguous = new Set<string>();
    const blocks: string[] = [];
    const decisionBlocks: string[] = [];
    const learningEntries: typeof entries = [];
    for (const entry of entries) {
      if (!Object.hasOwn(read.state.assistants ?? {}, entry.leadId)) continue;
      const key = decisionKeyOf(entry.block)?.toLowerCase() ?? "";
      const learning = key.startsWith("learning.") && key.length > "learning.".length;
      const review = pluginReviewKind(entry.block);
      if (review === "invalid") continue;
      const id = pair(entry);
      if (counts.get(id) !== 1) ambiguous.add(id);
      else if (learning || review !== null) {blocks.push(entry.block);if(learning&&review===null)learningEntries.push(entry);}
      else decisionBlocks.push(entry.block);
    }
    const presentation=pendingLearningPresentation(deps,learningEntries);
    return c.json({ blocks, ambiguous: ambiguous.size, ...(decisionBlocks.length?{decisionBlocks}:{}), ...(Object.keys(presentation).length?{presentation}:{}), ...(skipped.count?{skipped}:{}) }, 200);
  });
}
