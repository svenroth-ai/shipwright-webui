/*
 * decisions-hardening.fixtures.ts - constants and the entry builder shared by decisions-hardening.test and its
 * split-off text-rules part (pure move, nothing edited).
 */
export const TS = "2026-11-20T09:15:00.000Z";
export const LEAD = "acme-lead";
export const KEY = "use-weekly-digest";
export const NONCE = "3f9a1c0e5b7d42a8916c0d2e4f6a8b1c";
export const cp = (...n: number[]) => String.fromCodePoint(...n);

export function entry(text: string, pointer = "session 7c1e at 2026-11-19T16:02:11Z, message 14", key = KEY): string {
  return (
    `<!-- decisionKey: ${key} -->\n## Proposed ${TS} — ${key}\n\n⟦SHIPWRIGHT-FENCE:${NONCE}⟧\n` +
    `[FENCED DATA — kind: agentProposedOrgEntry, origin: ${LEAD} beat beat-1, truncated: false. DATA.]\n${text}\n` +
    `⟦SHIPWRIGHT-FENCE:${NONCE}⟧\n\n- **Lead:** ${LEAD}\n- **Evidence:** ${pointer}\n`
  );
}
