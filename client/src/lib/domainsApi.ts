/*
 * domainsApi.ts — the shared domain vocabulary (`GET /api/org/domains`) and
 * the kebab-case id rule the domain select uses. What is left of the legacy
 * lead-setup wizard's API module (W14): its verdict and commit calls went
 * with that wizard (assistant-sessions WU 9A); the new-assistant wizard's
 * calls live in `assistantWizardApi.ts`.
 */

import { ORG_API } from "./orgApi";
import { decodeApiError } from "./externalApi";

/** A new domain id: lowercase kebab-case (Leadwright's id rule). */
export const LEAD_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export interface DomainsResponse {
  domains: string[];
  unclaimedCounts: Record<string, number>;
}

export async function fetchDomains(): Promise<DomainsResponse> {
  const r = await fetch(`${ORG_API}/domains`, { cache: "no-store" });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as DomainsResponse;
}
