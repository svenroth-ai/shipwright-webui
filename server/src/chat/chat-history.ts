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

/** Wrapper lines a terminal session writes as user lines that are no message of the user (command output, background notices, memory notes). */
const DROPPED_WRAPPERS = ["<local-command-", "<bash-stdout>", "<bash-stderr>", "<task-notification>", "<user-memory-input>"];

/** The user's text of one line, or null when it is no user message (command output, reminders, empty). */
function userText(raw: string): string | { notice: string } | null {
  const text = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  // Only a text that BEGINS with the wrapper is a slash command; a message that merely mentions the tag stays as typed.
  if (text.startsWith("<command-name>") || text.startsWith("<command-message>")) {
    const name = /<command-name>\s*([^<]*?)\s*<\/command-name>/.exec(text)?.[1];
    if (!name) return null;
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim() ?? "";
    return `${name}${args === "" ? "" : ` ${args}`}`;
  }
  if (text.startsWith("<bash-input>")) {
    const cmd = /^<bash-input>([\s\S]*?)<\/bash-input>/.exec(text)?.[1]?.trim() ?? "";
    return cmd === "" ? null : `!${cmd}`;
  }
  if (text === "" || DROPPED_WRAPPERS.some((w) => text.startsWith(w))) return null;
  if (text.startsWith("[Request interrupted by user")) return { notice: "Request interrupted" };
  return text;
}

/** A message sent from the chat with images carries trailing "[Attached image: <path>]" lines (chat-session.ts addUserMessage): the text without them, and the base names the live item shows. */
function splitAttached(text: string): { text: string; images: string[] } {
  const lines = text.split("\n");
  const images: string[] = [];
  for (;;) {
    const m = /^\[Attached image: (.+)\]$/.exec(lines.at(-1)?.trim() ?? "");
    if (!m) break;
    images.unshift((m[1] ?? "").replace(/^.*[\\/]/, ""));
    lines.pop();
  }
  return { text: images.length === 0 ? text : lines.join("\n").trim(), images };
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

  private id(): string { return `h-${this.n++}`; }

  notice(text: string): void { this.items.push({ kind: "notice", id: this.id(), text, level: "info" }); }

  user(text: string, ts: number, images: string[] = []): void {
    const body = text.length > CHAT_LIMITS.textChars ? clip(text, CHAT_LIMITS.textChars) : text;
    this.items.push({ kind: "user", id: this.id(), text: body, ts, ...(images.length > 0 ? { images } : {}), ...(body !== text ? { truncated: true } : {}) });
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
    if (typeof t === "string") { const { text: body, images } = splitAttached(t); b.user(body, when, images); }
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
  const now = opts.now ?? Date.now();
  const b = new Builder();
  for (const o of lines) {
    if (!isRec(o) || o.isSidechain === true || o.isMeta === true || o.isCompactSummary === true) continue; // E-1
    if (o.type === "user") addUser(b, o, now);
    else if (o.type === "assistant") addAssistant(b, o);
    else if (o.type === "system" && o.subtype === "compact_boundary") b.notice(COMPACTED_TEXT);
    else if (o.type === "system" && o.subtype === "local_command" && typeof o.content === "string") { // a local slash command of a newer CLI: the typed command (E-2)
      const t = userText(o.content);
      if (typeof t === "string") b.user(t, Number.isNaN(Date.parse(str(o.timestamp))) ? now : Date.parse(str(o.timestamp)));
    }
  }
  let items = b.finish();
  const max = opts.maxItems ?? HISTORY_ITEM_CAP;
  const cut = opts.olderCut === true || items.length > max;
  if (items.length > max) items = items.slice(-max);
  if (cut) items.unshift({ kind: "notice", id: "h-cut", text: OLDER_NOT_SHOWN, level: "info" });
  return items;
}
