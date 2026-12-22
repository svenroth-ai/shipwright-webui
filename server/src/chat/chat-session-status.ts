/*
 * chat-session-status.ts — what a session knows about the CLI's activity besides its items (FR-01.86):
 * the text of what Claude Code says it is doing, the background tasks, and which kinds of unknown status
 * line were already noted. Split out of chat-session.ts (R-14).
 */
import { knownModels, rememberModels } from "./chat-known-models.js";
import { clip } from "./chat-limits.js";
import type { ChatBackgroundTask, ChatItem, ChatMeta, ChatModelChoice } from "./chat-types.js";

/** Reasons that mean "a status line of a kind this version does not know" (E-8): noted once per kind, quietly. */
const STATUS_KIND = /^unknown (system subtype|line type) /;
/** The kinds remembered per session; a flood of distinct ones cannot grow it. */
const MAX_KINDS = 50;

export class SessionStatus {
  activity: string | null = null;
  compacting = false;
  models: ChatModelChoice[] = [];
  background: ChatBackgroundTask[] = [];
  private readonly kinds = new Set<string>();

  /** When the turn (or a compaction) began, by the server's clock; null while nothing runs (R-8). */
  private turnStartedAt: number | null = null;

  /** `changed` tells the clients that the meta differs; `turnRunning` says whether a turn runs. */
  constructor(private readonly changed: () => void, private readonly now: () => number, private readonly turnRunning: () => boolean) {}

  forMeta(): Pick<ChatMeta, "background" | "activity" | "models" | "compacting" | "turnStartedAt" | "serverNow"> {
    return { background: this.background, activity: this.activity, ...(this.models.length > 0 ? { models: this.models } : knownModels().length > 0 ? { models: knownModels() } : {}), ...(this.compacting ? { compacting: true } : {}), ...(this.turnStartedAt !== null ? { turnStartedAt: this.turnStartedAt, serverNow: this.now() } : {}) };
  }

  /** The clock runs while a turn runs or a compaction does; it starts once and stops when both are over. Called before every frame that may change either. */
  syncClock(): void {
    if (!(this.turnRunning() || this.compacting)) this.turnStartedAt = null;
    else if (this.turnStartedAt === null) this.turnStartedAt = this.now();
  }

  /** The CLI says whether it is compacting; also cleared by the boundary, the turn's end and the exit (R-6). */
  setCompacting(on: boolean): void {
    if (on === this.compacting) return;
    this.compacting = on;
    this.syncClock();
    this.changed();
  }

  setActivity(text: string | null): void {
    if (text === this.activity) return;
    this.activity = text;
    this.changed();
  }

  setModels(list: ChatModelChoice[]): void {
    if (JSON.stringify(list) === JSON.stringify(this.models)) return;
    this.models = list;
    rememberModels(list);
    this.changed();
  }

  setBackground(list: ChatBackgroundTask[]): void {
    if (JSON.stringify(list) === JSON.stringify(this.background)) return;
    this.background = list;
    this.changed();
  }

  /** The session ended: nothing runs any more. The end itself sends the status frame. */
  endSession(): void {
    this.activity = null;
    this.compacting = false;
    this.background = [];
    this.kinds.clear();
  }

  /**
   * The notice an unknown line deserves, or null when the kind was noted already (E-8). A known-kind status line is a quiet
   * info without the line's content; anything else (a damaged line, an unknown request) stays a warning with a short sample (R-13).
   */
  noticeFor(reason: string, sample: string): { text: string; level: "info" | "warn" } | null {
    if (!STATUS_KIND.test(reason)) return { text: `The CLI sent something this version does not understand (${clip(reason, 80)})${sample === "" ? "" : `: ${clip(sample, 120)}`}`, level: "warn" };
    const kind = clip(reason, 80);
    if (this.kinds.has(kind)) return null;
    if (this.kinds.size < MAX_KINDS) this.kinds.add(kind);
    return { text: `Claude Code sent a status line this version does not know (${kind}).`, level: "info" };
  }
}

/** The patches that stop every task still marked running (the session ended). */
export function stoppedTaskPatches(items: readonly ChatItem[]): { id: string; patch: Partial<ChatItem> }[] {
  return items.flatMap((i) => (i.kind === "tool" && i.task?.status === "running" ? [{ id: i.id, patch: { task: { ...i.task, status: "stopped" as const }, ...(i.status === "running" ? { status: "done" as const } : {}) } }] : []));
}
