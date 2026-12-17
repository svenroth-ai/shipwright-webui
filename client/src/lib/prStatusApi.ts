/*
 * prStatusApi.ts — open/merged status source for the transcript PrLinkCard
 * (iterate-2026-05-30-pr-card-status). Backed by GET /api/external/pr-status
 * (gh CLI). Split out of externalApi.ts to keep that file off the
 * bloat-ratchet ceiling. `PrState`/`PrStatus` are a verbatim mirror of the
 * server's `server/src/core/pr-status.ts` (ADR-080 — no cross-package import).
 */

import { EXTERNAL_API, httpJson } from "./externalApi";

export type PrState = "open" | "merged" | "closed" | "draft" | "unknown";

export interface PrStatus {
  state: PrState;
  merged: boolean;
}

export async function getPrStatus(prUrl: string): Promise<PrStatus> {
  return await httpJson<PrStatus>(
    `${EXTERNAL_API}/pr-status?url=${encodeURIComponent(prUrl)}`,
  );
}

/**
 * Verbatim client mirror of the server's `validatePrUrl` shape
 * (server/src/core/pr-status.ts, ADR-080 - no cross-package import): only an
 * https github.com pull request URL is ever sent to the status route or
 * rendered as a link target next to a status pill.
 */
const PR_URL_RE = /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/\d+(?:[/?#].*)?$/;

export function isGithubPullUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length === 0 || url.length > 400 || url.includes("\0")) return false;
  const m = /\/pull\/(\d+)/.exec(url);
  return PR_URL_RE.test(url) && m !== null && Number.parseInt(m[1], 10) > 0; // the server rejects pull/0 too
}
