/*
 * legacy-write-freeze.ts — the freeze of every legacy write into
 * Leadwright's files (assistant-sessions WU B2, brief 1a / 2b.2 / 5b).
 *
 * Leadwright keeps every assistant in `<leadsRoot>/leadwright.json` and is
 * its only writer (through its CLI). The legacy files this server used to
 * write — the org chart, the daemon config and a lead's charter — are no
 * longer read by Leadwright (LW 0A2, LW 0B), and leadwright.json itself is
 * written only through the CLI. A write to any of them answers 409
 * "moved to leadwright.json" and touches nothing (the legacy wizard's
 * frozen Finish route is gone since WU 9A; the new wizard creates through
 * `leadwright state create`, routes/org-assistant-wizard.ts):
 *   - PUT /api/external/org/file for one of the targets below (file-write.ts).
 * The shared organisation documents (conventions, principal, AGENTS,
 * decision log, proposed decisions) are unchanged; learnings edits move to
 * the CLI in WU 14C.
 *
 * This module is the only production module that names the two legacy file
 * names (`__tests__/no-legacy-org-reads.test.ts` pins that).
 */
import path from "node:path";

export const MOVED_TO_LEADWRIGHT_JSON = {
  error: "moved_to_leadwright_json",
  message: "moved to leadwright.json",
} as const;

export type MovedToLeadwrightJson = typeof MOVED_TO_LEADWRIGHT_JSON;

const FROZEN_FILES = new Set(["org-chart.json", "daemon-config.json", "leadwright.json"]);
const CHARTER_RE = /^[^/]+\/charter\.md$/;

/**
 * True when a leads-root-relative path names a frozen target. Compared after
 * separator and dot-segment normalisation, without trailing separators (the
 * path resolver drops them too), and case-folded, so `./ORG-CHART.JSON`,
 * `writer\\charter.md` or `writer/charter.md/.` cannot slip past it. The file
 * route also checks the RESOLVED target (file-write.ts).
 */
export function isFrozenLegacyTarget(relpath: string): boolean {
  const normalized = path.posix
    .normalize(relpath.replace(/\\/g, "/"))
    .replace(/^(\.\/)+/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  return FROZEN_FILES.has(normalized) || CHARTER_RE.test(normalized);
}
