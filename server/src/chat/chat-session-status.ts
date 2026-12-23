/*
 * chat-session-status.ts — what a session knows about the CLI's activity besides its items (FR-01.86):
 * the text of what Claude Code says it is doing, the background tasks, and which kinds of unknown status
 * line were already noted. Split out of chat-session.ts (R-14). It also builds the quiet notices for a
 * pull request and for the CLI's own notice (FR-01.86, P-1, N-1).
 */
import { knownModels, rememberModels } from "./chat-known-models.js";
import { clip } from "./chat-limits.js";
import type { CliEvent } from "./chat-protocol.js";
import { redactAddresses } from "./chat-redact.js";
import type { ChatBackgroundTask, ChatItem, ChatMeta, ChatModelChoice } from "./chat-types.js";

/** Reasons that mean "a status line of a kind this version does not know" (E-8): noted once per kind, quietly. */
const STATUS_KIND = /^unknown (system subtype|line type) /;
/** The kinds remembered per session; a flood of distinct ones cannot grow it. */
const MAX_KINDS = 50;

/** Notices one source (pull requests, CLI notices) may add per session; after that nothing more of it is shown (N-b). */
const MAX_SOURCE_NOTICES = 20;
const MAX_NOTICE_CHARS = 500;
const MAX_FIELD_CHARS = 200;
const MAX_URL_CHARS = 2048;
/** Text is cut to this before the work below, far above what is ever shown. */
const MAX_RAW_CHARS = 8000;
const TERMINAL_HINT = / ?· ctrl\+\S{1,30} to [^·]*$/i;

/** Untrusted text: no control or direction characters, no terminal hint, no address, then clipped (in this order, N-a). */
function cleanText(raw: string, max: number): string {
  const plain = raw.slice(0, MAX_RAW_CHARS).replace(/\p{Bidi_Control}/gu, "").replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
  return clip(redactAddresses(plain.replace(TERMINAL_HINT, "")).trim(), max);
}

/** Whether the percent-decoded address names claude.ai as a host (not as part of a longer name); decoded byte by byte, so it never throws, and at most three times. */
function namesClaude(address: string): boolean {
  let text = address;
  for (let round = 0; round < 3; round++) text = text.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  return /(?<![a-z0-9-])claude\.ai(?![a-z0-9-])/i.test(text);
}

/** The link is decided here (N-c): https, no sign-in data, not a claude.ai address, at most 2048 characters. */
function addressOf(raw: string): { href?: string; shown: string } {
  const url = raw.replace(/\p{Bidi_Control}|\p{Cc}/gu, ""); // first, so that no check can be split by a character that is not shown
  let parsed: URL | null = null;
  try { parsed = new URL(url); } catch { /* shown as text */ }
  const host = parsed?.hostname.replace(/\.+$/, "") ?? "";
  const claude = host === "claude.ai" || host.endsWith(".claude.ai");
  const signedIn = parsed !== null && (parsed.username !== "" || parsed.password !== "");
  // A Remote Control address is never linked or shown, wherever in the address it sits (R-5, C-5).
  if (claude || namesClaude(url) || (parsed !== null && namesClaude(parsed.href))) return { shown: "[address]" };
  if (parsed && parsed.protocol === "https:" && !signedIn && url.length <= MAX_URL_CHARS && parsed.href.length <= MAX_URL_CHARS) return { href: parsed.href, shown: "" };
  if (!parsed && url.includes("@")) return { shown: "[address]" }; // sign-in data cannot be told apart from the rest
  if (parsed && signedIn) { parsed.username = ""; parsed.password = ""; }
  const text = (parsed && signedIn ? parsed.href : url).slice(0, MAX_RAW_CHARS);
  return { shown: clip(text.replace(/\/\/[^/?#\s]*@/, "//"), MAX_FIELD_CHARS) };
}

export interface SourceNotice { text: string; href?: string }

export class SessionStatus {
  activity: string | null = null;
  compacting = false;
  models: ChatModelChoice[] = [];
  background: ChatBackgroundTask[] = [];
  private readonly kinds = new Set<string>();
  private readonly seenPublished = new Set<string>();
  private readonly seenNotices = new Set<string>();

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
    this.seenPublished.clear();
    this.seenNotices.clear();
  }

  /** True when `key` is new and the source still has room; it is then remembered. */
  private first(seen: Set<string>, key: string): boolean {
    if (seen.has(key) || seen.size >= MAX_SOURCE_NOTICES) return false;
    seen.add(key);
    return true;
  }

  /** One line per address and action for a pull or merge request, or null (P-1). */
  publishedNotice(ev: Extract<CliEvent, { kind: "published" }>): SourceNotice | null {
    const action = cleanText(ev.action, 40);
    if (!this.first(this.seenPublished, `pr:${action} ${ev.url.slice(0, MAX_URL_CHARS)}`)) return null;
    const provider = cleanText(ev.provider, 40);
    const identifier = cleanText(ev.identifier, 40);
    const name = [cleanText(ev.repo, MAX_FIELD_CHARS), identifier === "" ? "" : `#${identifier.replace(/^[#!]/, "")}`].filter((s) => s !== "").join(" ");
    const { href, shown } = addressOf(ev.url);
    const text = [`${/gitlab/i.test(provider) ? "Merge" : "Pull"} request ${action || "reported"}:`, name, provider === "" ? "" : `(${provider})`, shown].filter((s) => s !== "").join(" ");
    return { text, ...(href ? { href } : {}) };
  }

  /** The CLI's own notice, once per key, or null (N-1). */
  cliNotice(ev: Extract<CliEvent, { kind: "cli_notice" }>): SourceNotice | null {
    const text = cleanText(ev.text, MAX_NOTICE_CHARS);
    if (text === "") return null;
    return this.first(this.seenNotices, `note:${ev.key.slice(0, MAX_URL_CHARS) || text}`) ? { text } : null;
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
