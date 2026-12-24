/*
 * org-skill-write.ts — the browser view of `leadwright skill write` (FR-01.81),
 * canonical for `client/src/lib/skillMdApi.ts` (CLAUDE.md DO-NOT #7, guarded by
 * `org-skill-write-schema-sync.test.ts`). No host path of the CLI reply is part
 * of any of these.
 */

/** One of Leadwright's warnings about the written file. An unknown code keeps its message. */
export interface SkillWriteWarningView {
  code: string;
  message: string;
  /** `permission-keys-changed`: the frontmatter keys that changed. */
  keys: string[];
  /** `skill-shared`: the other assistants that use the same file. */
  assistants: string[];
}

/** One authoring-limit finding of the skill check. */
export interface SkillCheckFindingView {
  limit: string;
  kind: string;
  detail: string;
}

/** The skill check Leadwright ran after the write. `ran: false` never undoes the write. */
export interface SkillWriteCheckView {
  ran: boolean;
  /** Why it did not run (Leadwright's slug); null when it ran. */
  reason: string | null;
  findings: SkillCheckFindingView[];
  underControl: boolean | null;
  changedSinceControl: boolean | null;
  /** The file changed again while the check ran. */
  superseded: boolean;
}

export interface SkillWriteView {
  hash: string;
  /** false: the file already held these bytes; nothing was written. */
  changed: boolean;
  backupDirectory?: string;
  warnings: SkillWriteWarningView[];
  check: SkillWriteCheckView;
}

/** The file as it is now: what a conflicting save (412) carries as `current`. */
export interface SkillMdCurrentView {
  hash: string;
  text: string;
}
