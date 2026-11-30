/*
 * commit.ts — POST /api/external/org/leads/commit
 * (iterate-2026-09-07-leadwright-setup-wizard, W14; frozen by
 * assistant-sessions WU B2).
 *
 * The legacy lead setup wizard's Finish used to write charter.md, a
 * daemon-config.json addition and an org-chart.json entry under a lock.
 * Leadwright reads none of those any more (LW 0A2 / 0B): every assistant
 * lives in `<leadsRoot>/leadwright.json`, and Leadwright's CLI is its only
 * writer. The commit therefore answers 409 "moved to leadwright.json" to
 * every request, before reading the body, and writes nothing. Creating an
 * assistant comes back with the new wizard (WU 9A), through the CLI
 * (`core/leadwright-cli-client.ts`). The verdict route (the read-only
 * pre-flight preview) is unchanged.
 */
import type { Hono } from "hono";

import { MOVED_TO_LEADWRIGHT_JSON, type MovedToLeadwrightJson } from "./legacy-write-freeze.js";

export interface CommitCoreResult {
  status: 409;
  body: MovedToLeadwrightJson;
}

/** Shared by the secret-gated route and the plain `/api/org/leads/commit` mirror. */
export function commitCore(): CommitCoreResult {
  return { status: 409, body: { ...MOVED_TO_LEADWRIGHT_JSON } };
}

export function registerCommitRoute(app: Hono): void {
  app.post("/api/external/org/leads/commit", (c) => {
    const result = commitCore();
    return c.json(result.body, result.status);
  });
}
