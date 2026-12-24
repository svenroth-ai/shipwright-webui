/*
 * skillMdApi.ts — read an assistant's SKILL.md for editing and save it through
 * Leadwright (FR-01.81), over `/api/org/leads/:id/{skill,skill/write}`.
 *
 * The view types are a VERBATIM mirror of `server/src/types/org-skill-write.ts`
 * (canonical) — CLAUDE.md DO-NOT #7, guarded by
 * `server/src/types/org-skill-write-schema-sync.test.ts`.
 */
import { cliErrorText, type AssistantSkillView } from "./assistantApi";
import { ApiError, decodeApiError } from "./externalApi";
import { MarkdownConflictError } from "./markdownFileApi";
import { ORG_API } from "./orgApi";

export interface SkillWriteWarningView {
  code: string;
  message: string;
  keys: string[];
  assistants: string[];
}

export interface SkillCheckFindingView {
  limit: string;
  kind: string;
  detail: string;
}

export interface SkillWriteCheckView {
  ran: boolean;
  reason: string | null;
  findings: SkillCheckFindingView[];
  underControl: boolean | null;
  changedSinceControl: boolean | null;
  superseded: boolean;
}

export interface SkillWriteView {
  hash: string;
  changed: boolean;
  backupDirectory?: string;
  warnings: SkillWriteWarningView[];
  check: SkillWriteCheckView;
}

export interface SkillMdCurrentView {
  hash: string;
  text: string;
}

/**
 * What a save that did not fail ended as. `audit-failed`: written, only
 * Leadwright's audit line is missing. `unconfirmed`: no success answer (it was
 * lost, or a repeat met its own write), but the file holds the text that was sent.
 */
export type SkillSaveResult = { kind: "saved"; view: SkillWriteView } | { kind: "audit-failed" } | { kind: "unconfirmed" };

const NEEDS_UPDATE = "this Leadwright cannot save skill files yet; update Leadwright to f67d6d6 or newer";
const UNKNOWN_OUTCOME =
  "The answer did not arrive, and the file does not show your text. Your draft is kept: wait a moment, then save again (a file that changed meanwhile is reported, not overwritten).";

const REASON_TEXT: Record<string, string> = {
  "skill-backup-unavailable": "Leadwright could not make a private backup beside this skill. Use a local skill folder outside Git, or have the operator exclude its backup folder from Git.",
  "skill-backup-changed": "the skill or its backup changed. Check the backup again.",
  "skill-md-too-large": "the SKILL.md would be larger than Leadwright accepts (128 KiB)",
  "skill-md-not-utf8": "the SKILL.md on disk, or the new text, is not valid UTF-8; if the file is the cause, save it as UTF-8 in another editor first",
  "skill-md-linked": "the SKILL.md is a link to another file, which Leadwright does not overwrite",
  "skill-moved": "the skill folder moved while saving; close the editor and open it again",
  "skill-md-unreadable": "Leadwright cannot read the SKILL.md",
  "skill-path-unreadable": "Leadwright cannot read the skill folder",
  "skill-name-invalid": "the assistant's skill name is not a valid folder name",
  "skill-root-not-absolute": "a skill folder in Leadwright's configuration is not an absolute path",
  "assistant-archived": "the assistant is archived",
};

/** One plain sentence for a refused read or save. */
export function skillSaveErrorText(err: unknown): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : "unknown error";
  const reason = typeof err.payload.reason === "string" ? err.payload.reason : "";
  const message = typeof err.payload.message === "string" ? err.payload.message : "";
  if (reason === "skill-frontmatter-invalid") {
    return `${message || "the header between the --- lines is not valid YAML"}. Leadwright checks the whole header on every save, also lines you did not change: put a value that contains ": " or starts with a special character in quotes.`;
  }
  if (reason === "skill-name-changed") return `${message || "the name in the header changed"}. The name line in the header must stay as it is.`;
  if (reason && REASON_TEXT[reason]) return REASON_TEXT[reason];
  if (err.code === "skill_changed") return "the assistant has another skill by now; close the editor and open it again";
  if (err.code === "busy") return "Leadwright is busy with another change; try again in a moment";
  if (err.code === "denied" && !reason) return "Leadwright did not accept the Command Center's operator secret";
  if (err.code === "body_too_large") return REASON_TEXT["skill-md-too-large"];
  if (err.code === "usage" || err.code === "skill_backup_update_needed") return "Update Leadwright to a version with private skill backups.";
  if (err.code === "timeout") return "The backup result is unknown. Check the backup again before trying another restore.";
  return cliErrorText(err);
}

const skillUrl = (id: string) => `${ORG_API}/leads/${encodeURIComponent(id)}/skill`;

/** `GET /api/org/leads/:id/skill`, fresh, with the hash a save needs. */
export async function loadSkillMd(id: string): Promise<{ skill: string; text: string; hash: string }> {
  const r = await fetch(skillUrl(id), { cache: "no-store" });
  if (!r.ok) throw new Error(skillSaveErrorText(await decodeApiError(r)));
  const view = (await r.json()) as AssistantSkillView;
  if (typeof view.hash !== "string") throw new Error(NEEDS_UPDATE);
  return { skill: view.skill, text: view.text, hash: view.hash };
}

/** Saved only when the same skill's file now holds exactly what was sent (the editor already sends the file's own style). */
async function afterUnknownOutcome(id: string, sent: { skill: string; text: string }): Promise<SkillSaveResult> {
  const now = await loadSkillMd(id).catch(() => null);
  if (now && now.skill === sent.skill && now.text === sent.text) return { kind: "unconfirmed" };
  throw new Error(UNKNOWN_OUTCOME);
}

export interface SkillBackupView {
  skill: string;
  affected: string[];
  backupDirectory: string;
  token: string | null;
}

export async function skillBackup(id: string, request: { action: "status" } | { action: "restore"; token: string }): Promise<SkillBackupView> {
  const response = await fetch(`${skillUrl(id)}/backup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    const error = await decodeApiError(response);
    if (request.action === "restore" && (error.payload.outcomeUnknown === true || error.payload.applied === true))
      throw new Error("The restore result could not be confirmed. Check the backup again before trying anything else.");
    throw new Error(skillSaveErrorText(error));
  }
  return await response.json() as SkillBackupView;
}

/**
 * `POST /api/org/leads/:id/skill/write`. Throws `MarkdownConflictError` (with
 * the file as it is now) when it changed since `hash`.
 */
export async function saveSkillMd(id: string, change: { skill: string; hash: string; text: string }): Promise<SkillSaveResult> {
  let r: Response;
  try {
    r = await fetch(`${skillUrl(id)}/write`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(change),
    });
  } catch {
    return afterUnknownOutcome(id, change);
  }
  if (r.ok) {
    const view = (await r.json().catch(() => null)) as SkillWriteView | null;
    return view ? { kind: "saved", view } : afterUnknownOutcome(id, change);
  }
  const err = await decodeApiError(r);
  if (err.status === 412) {
    const current = err.payload.current as Partial<SkillMdCurrentView> | null | undefined;
    const usable = typeof current?.hash === "string" && typeof current.text === "string" ? (current as SkillMdCurrentView) : null;
    // The file already holds exactly this text (a repeated save, a late answer): nothing is in conflict.
    if (usable && usable.text === change.text) return { kind: "unconfirmed" };
    throw new MarkdownConflictError(usable?.hash ?? null, usable?.text ?? null);
  }
  if (err.payload.applied === true) return { kind: "audit-failed" };
  // A gateway between browser and server answers without the route's JSON, possibly after the write landed.
  const fromGateway = err.status >= 500 && err.code.startsWith("HTTP ");
  if (err.payload.outcomeUnknown === true || fromGateway) return afterUnknownOutcome(id, change);
  throw new Error(skillSaveErrorText(err));
}
