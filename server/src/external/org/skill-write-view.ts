/*
 * skill-write-view.ts — projects Leadwright's `skill write` reply onto
 * `types/org-skill-write.ts` (FR-01.81).
 *
 * Only `hash` and `changed` are required: the file is already written when the
 * reply arrives, so a warning or a check result of an unexpected shape must
 * never turn a done write into an error. `skillMdPath` and the check's free
 * text (`message`, `control.lines`) name host paths and are not projected.
 */
import type { LeadwrightCliReply } from "../../core/leadwright-cli-client.js";
import type { SkillCheckFindingView, SkillMdCurrentView, SkillWriteCheckView, SkillWriteView, SkillWriteWarningView } from "../../types/org-skill-write.js";

const HASH_RE = /^[0-9a-f]{64}$/;
const SLUG_RE = /^[a-z0-9-]{1,64}$/;
const TEXT_MAX = 400;
const LIST_MAX = 20;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, LIST_MAX).map((x) => x.slice(0, TEXT_MAX)) : []);

function warnings(raw: unknown): SkillWriteWarningView[] {
  if (!Array.isArray(raw)) return [];
  const out: SkillWriteWarningView[] = [];
  for (const w of raw.slice(0, LIST_MAX)) {
    if (!isRecord(w) || typeof w.code !== "string" || typeof w.message !== "string") continue;
    out.push({ code: w.code.slice(0, 64), message: w.message.slice(0, TEXT_MAX), keys: names(w.keys), assistants: names(w.assistants) });
  }
  return out;
}

/** `check_skills.py`'s entry carries `findings: [{limit, kind, detail}]`. */
function findings(raw: unknown): SkillCheckFindingView[] {
  const list = isRecord(raw) && Array.isArray(raw.findings) ? raw.findings : [];
  const out: SkillCheckFindingView[] = [];
  for (const f of list.slice(0, LIST_MAX)) {
    if (!isRecord(f) || typeof f.limit !== "string" || typeof f.detail !== "string") continue;
    out.push({ limit: f.limit.slice(0, 64), kind: typeof f.kind === "string" ? f.kind.slice(0, 32) : "", detail: f.detail.slice(0, TEXT_MAX) });
  }
  return out;
}

const notRun = (reason: string): SkillWriteCheckView => ({ ran: false, reason, findings: [], underControl: null, changedSinceControl: null, superseded: false });

function check(raw: unknown): SkillWriteCheckView {
  if (!isRecord(raw) || typeof raw.ran !== "boolean") return notRun("skill-check-output-invalid");
  if (!raw.ran) return notRun(typeof raw.reason === "string" && SLUG_RE.test(raw.reason) ? raw.reason : "skill-check-script-failed");
  const control = isRecord(raw.control) ? raw.control : {};
  return {
    ran: true,
    reason: null,
    findings: findings(raw.findings),
    underControl: typeof control.underControl === "boolean" ? control.underControl : null,
    changedSinceControl: typeof control.changedSinceControl === "boolean" ? control.changedSinceControl : null,
    superseded: raw.superseded === true,
  };
}

export function skillWriteView(reply: LeadwrightCliReply): SkillWriteView | null {
  const { hash, changed } = reply;
  if (typeof hash !== "string" || !HASH_RE.test(hash) || typeof changed !== "boolean") return null;
  const location = reply.backupDirectory;
  return { hash, changed, warnings: warnings(reply.warnings), check: check(reply.check),
    ...(typeof location === "string" && location.length <= 4096 ? { backupDirectory: location } : {}) };
}

/** A conflict's `current`; null when it does not read as the file (the 412 then goes without it). */
export function pickSkillMdCurrent(current: Record<string, unknown>): SkillMdCurrentView | null {
  const { hash, text } = current;
  return typeof hash === "string" && HASH_RE.test(hash) && typeof text === "string" ? { hash, text } : null;
}
