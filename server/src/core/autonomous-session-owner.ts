import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import path from "node:path";
import { listCampaignWorktrees } from "./campaign-worktree-root.js";
import { realPathGuard } from "./path-guard.js";

const MAX_LOCK_BYTES = 4096;

function readLock(absolute: string): unknown {
  // Validate and read the same open file. A replacement at the path is not
  // the file whose size we checked; concurrent growth is bounded separately.
  const fd = openSync(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_LOCK_BYTES) return null;
    const bytes = Buffer.alloc(MAX_LOCK_BYTES + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    return offset > MAX_LOCK_BYTES ? null : JSON.parse(bytes.toString("utf8", 0, offset));
  } finally {
    closeSync(fd);
  }
}

/** The campaign lock names the actual session, even if its task has no campaign title. */
export function ownsAutonomousCampaign(projectRoot: string, sessionUuid: string): boolean {
  return listCampaignWorktrees(projectRoot).some(({ root, slug }) => {
    if (slug.includes("--")) return false; // only the campaign root owns the lock
    const lock = realPathGuard(root, path.join(root, ".shipwright", "campaign_session.lock.json"));
    if (!lock.ok) return false;
    try {
      const owner: unknown = readLock(lock.absolute);
      return !!owner && typeof owner === "object" && "session_id" in owner && owner.session_id === sessionUuid;
    } catch {
      return false; // released, unreadable or not an intact campaign lock
    }
  });
}
