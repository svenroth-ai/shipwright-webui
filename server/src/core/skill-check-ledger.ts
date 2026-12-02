/*
 * skill-check-ledger.ts — which skills this server's `leadwright skill check`
 * reported as checked, recently (assistant-sessions WU 9B, AS-14: "a skill
 * change always goes through the skill check").
 *
 * The wizard's `GET /api/org/assistants/skill-check` records the skill name
 * of every check that came back with a readable result; the assistant page's
 * skill Edit (`routes/org-assistant-edit.ts`) refuses to set a skill this
 * ledger does not hold, so a skill change cannot skip the check by calling the
 * write route directly. Process memory only: after a restart the operator
 * runs the check again. Entries expire after `ttlMs` and the ledger keeps at
 * most `max` names (the oldest go first).
 */

export interface SkillCheckLedger {
  record(skill: string): void;
  has(skill: string): boolean;
}

export const SKILL_CHECK_LEDGER_TTL_MS = 60 * 60 * 1000;
const MAX_ENTRIES = 200;

export function createSkillCheckLedger(opts: { ttlMs?: number; max?: number; now?: () => number } = {}): SkillCheckLedger {
  const ttlMs = opts.ttlMs ?? SKILL_CHECK_LEDGER_TTL_MS;
  const max = opts.max ?? MAX_ENTRIES;
  const now = opts.now ?? Date.now;
  const checkedAt = new Map<string, number>();
  return {
    record(skill) {
      checkedAt.delete(skill); // re-insert: Map order is the age order the cap trims by
      checkedAt.set(skill, now());
      while (checkedAt.size > max) checkedAt.delete(checkedAt.keys().next().value as string);
    },
    has(skill) {
      const at = checkedAt.get(skill);
      if (at === undefined) return false;
      if (now() - at > ttlMs) {
        checkedAt.delete(skill);
        return false;
      }
      return true;
    },
  };
}
