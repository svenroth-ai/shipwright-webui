/*
 * chat-history.ts — the earlier conversation of a task as chat items (FR-01.86, "the earlier conversation").
 *
 * Pure: the parsed lines of Claude's session JSONL in, `ChatItem[]` out. Nothing here reads a file; the
 * caller (chat-history-load.ts) reads the bounded tail. What is shown: user messages (a typed slash command
 * as the command), assistant text and thinking, tool calls with their result, and the compaction notice.
 * What is not: subagent lines, meta lines, the compaction summary, local command output, system reminders.
 * Every tool call is a finished activity line: an answerable card is never rebuilt (permission requests,
 * questions and plans are tool calls in the file and stay tool lines).
 *
 * Ids start with `h-`, which no live id does (a live id is a tool_use id, `<message id>:<n>`, `u-`, `n-`,
 * `req:`), so an earlier item never collides with one the CLI prints later (E-9).
 */
import { CHAT_LIMITS, clip, clipBytes } from "./chat-limits.js";
import type { ChatItem } from "./chat-types.js";

/** At most this many earlier items are shown; older ones are cut (AC-3). */
export const HISTORY_ITEM_CAP = 400;
export const OLDER_NOT_SHOWN = "Older messages are not shown.";
export const COMPACTED_TEXT = "Conversation compacted"; // the live notice of chat-reducer.ts
export const IMAGE_MARKER = "[image]";

export interface HistoryOptions {
  /** The read began inside the file: older lines exist that are not part of `lines`. */
  olderCut?: boolean;
  maxItems?: number;
  /** The `ts` of a user message whose line has no readable timestamp. */
  now?: number;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The user's text of one line, or null when it is no user message (local command output, reminders, empty). */
function userText(raw: string): string | { notice: string } | null {
  const name = /<command-name>\s*([^<]*?)\s*<\/command-name>/.exec(raw)?.[1];
  if (name) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(raw)?.[1]?.trim() ?? "";
    return `${name}${args === "" ? "" : ` ${args}`}`;
  }
  const text = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  if (text === "" || text.startsWith("<local-command-") || text.startsWith("<command-message>")) return null;
  if (text.startsWith("[Request interrupted by user")) return { notice: "Request interrupted" };
  return text;
}

/** A tool result's content (a string, or blocks) as one text; an image block becomes the marker. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b) => (isRec(b) && b.type === "text" ? str(b.text) : isRec(b) && b.type === "image" ? IMAGE_MARKER : "")).filter((s) => s !== "").join("\n");
}

class Builder {
  readonly items: ChatItem[] = [];
  private readonly tools = new Map<string, number>();
  private n = 0;

  constructor(private readonly now: number) {}

  private id(): string { return `h-${this.n++}`; }

  notice(text: string): void { this.items.push({ kind: "notice", id: this.id(), text, level: "info" }); }

  user(text: string, ts: number): void {
    const body = text.length > CHAT_LIMITS.textChars ? clip(text, CHAT_LIMITS.textChars) : text;
    this.items.push({ kind: "user", id: this.id(), text: body, ts, ...(body !== text ? { truncated: true } : {}) });
  }

  text(kind: "assistant_text" | "thinking", text: string): void {
    if (text.trim() === "") return;
    const body = text.length > CHAT_LIMITS.textChars ? clip(text, CHAT_LIMITS.textChars) : text;
    this.items.push({ kind, id: this.id(), text: body, done: true, ...(body !== text ? { truncated: true } : {}) });
  }

  tool(useId: string, name: string, input: unknown): void {
    const rec = isRec(input) ? input : {};
    const big = Buffer.byteLength(JSON.stringify(rec), "utf8") > CHAT_LIMITS.toolResultBytes;
    this.items.push({ kind: "tool", id: this.id(), name, input: big ? {} : rec, status: "running", ...(big ? { truncated: true } : {}) });
    if (useId !== "") this.tools.set(useId, this.items.length - 1);
  }

  /** A result whose call is not in this read (it fell before the cut) is dropped, never shown as an orphan (E-3). */
  result(useId: string, content: unknown, isError: boolean): void {
    const at = this.tools.get(useId);
    const item = at === undefined ? undefined : this.items[at];
    if (item?.kind !== "tool" || item.status !== "running") return;
    const { text, truncated } = clipBytes(resultText(content), CHAT_LIMITS.toolResultBytes);
    item.status = isError ? "error" : "done";
    item.result = text;
    if (truncated) item.truncated = true;
  }

  /** A call without a result at the end of the read was cut off: the error state, like a live interrupted turn (E-10). */
  finish(): ChatItem[] {
    for (const i of this.items) if (i.kind === "tool" && i.status === "running") i.status = "error";
    return this.items;
  }
}

function addUser(b: Builder, o: Rec, now: number): void {
  const content = (o.message as Rec | undefined)?.content;
  const ts = Date.parse(str(o.timestamp));
  const when = Number.isNaN(ts) ? now : ts;
  const emit = (raw: string): void => {
    const t = userText(raw);
    if (typeof t === "string") b.user(t, when);
    else if (t) b.notice(t.notice);
  };
  if (typeof content === "string") return emit(content);
  if (!Array.isArray(content)) return;
  const texts: string[] = [];
  for (const blk of content) {
    if (!isRec(blk)) continue;
    if (blk.type === "tool_result") b.result(str(blk.tool_use_id), blk.content, blk.is_error === true);
    else if (blk.type === "text") texts.push(str(blk.text));
    else if (blk.type === "image") texts.push(IMAGE_MARKER); // the picture itself is never sent
  }
  if (texts.length > 0) emit(texts.join("\n"));
}

function addAssistant(b: Builder, o: Rec): void {
  const content = (o.message as Rec | undefined)?.content;
  if (typeof content === "string") return b.text("assistant_text", content);
  if (!Array.isArray(content)) return;
  for (const blk of content) {
    if (!isRec(blk)) continue;
    if (blk.type === "text") b.text("assistant_text", str(blk.text));
    else if (blk.type === "thinking") b.text("thinking", str(blk.thinking));
    else if (blk.type === "tool_use") b.tool(str(blk.id), str(blk.name), blk.input);
  }
}

/** Parsed JSONL lines to chat items, oldest first. Lines that cannot be understood are skipped (AC-5). */
export function mapHistory(lines: readonly unknown[], opts: HistoryOptions = {}): ChatItem[] {
  const b = new Builder(opts.now ?? Date.now());
  for (const o of lines) {
    if (!isRec(o) || o.isSidechain === true || o.isMeta === true || o.isCompactSummary === true) continue; // E-1
    if (o.type === "user") addUser(b, o, opts.now ?? Date.now());
    else if (o.type === "assistant") addAssistant(b, o);
    else if (o.type === "system" && o.subtype === "compact_boundary") b.notice(COMPACTED_TEXT);
  }
  let items = b.finish();
  const max = opts.maxItems ?? HISTORY_ITEM_CAP;
  const cut = opts.olderCut === true || items.length > max;
  if (items.length > max) items = items.slice(-max);
  if (cut && items.length > 0) items.unshift({ kind: "notice", id: "h-cut", text: OLDER_NOT_SHOWN, level: "info" });
  return items;
}
