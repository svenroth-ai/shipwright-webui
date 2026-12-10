import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { listCampaignWorktrees } from "./campaign-worktree-root.js";
import { realPathGuard } from "./path-guard.js";

/** The campaign lock names the actual session, even if its task has no campaign title. */
export function ownsAutonomousCampaign(projectRoot: string, sessionUuid: string): boolean {
  return listCampaignWorktrees(projectRoot).some(({ root, slug }) => {
    if (slug.includes("--")) return false; // only the campaign root owns the lock
    const lock = realPathGuard(root, path.join(root, ".shipwright", "campaign_session.lock.json"));
    if (!lock.ok) return false;
    try {
      const stat = statSync(lock.absolute);
      if (!stat.isFile() || stat.size > 4096) return false;
      const owner: unknown = JSON.parse(readFileSync(lock.absolute, "utf8"));
      return !!owner && typeof owner === "object" && "session_id" in owner && owner.session_id === sessionUuid;
    } catch {
      return false; // released, unreadable or not an intact campaign lock
    }
  });
}
