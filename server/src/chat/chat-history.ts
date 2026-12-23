/*
 * chat-history.ts — the earlier conversation of a task as chat items (FR-01.86, "the earlier conversation").
 *
 * Pure: the parsed lines of Claude's session JSONL in (each with its byte offset), `ChatItem[]` out. Nothing
 * here reads a file; chat-history-window.ts does. What is shown: user messages (a typed slash command
 * as the command), assistant text and thinking, tool calls with their result, and the compaction notice.
 * What is not: subagent lines, meta lines, the compaction summary, local command output, system reminders.
 * Every tool call is a finished activity line: an answerable card is never rebuilt (permission requests,
 * questions and plans are tool calls in the file and stay tool lines).
 *
 * Ids are `h-<byte offset of the line>-<index within the line>` (`historyId`), the same for the seed and for an
 * older page. No live id starts with `h-` (a live id is a tool_use id, `<message id>:<n>`, `u-`, `n-`, `req:`),
 * so an earlier item never collides with one the CLI prints later (E-9).
 */
import { AGENT_ID_RE } from "../core/session-info/subagent-transcript.js";
import { queuedUserContent, saysHuman } from "./chat-history-queued.js";
import type { HistoryLine } from "./chat-history-window.js";
import { CHAT_LIMITS, clip, clipBytes } from "./chat-limits.js";
import type { ChatItem } from "./chat-types.js";

/** At most this many items per seed or page; older lines are cut as whole lines (AC-3). */
export const HISTORY_ITEM_CAP = 400;
export const COMPACTED_TEXT = "Conversation compacted"; // the live notice of chat-reducer.ts
export const IMAGE_MARKER = "[image]";

export const historyId = (at: number, index: number): string => `h-${at}-${index}`;

export interface HistoryOptions {
  maxItems?: number;
  /** The lines reach the end of the file: a call without a result was cut off there. Otherwise its result is elsewhere. Default true. */
  endsAtFileEnd?: boolean;
  /** The `ts` of a user message whose line has no readable timestamp. */
  now?: number;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Wrapper lines a terminal session writes as user lines that are no message of the user (command output, background notices, memory notes). */
const DROPPED_WRAPPERS = ["<local-command-", "<bash-stdout>", "<bash-stderr>", "<task-notification>", "<user-memory-input>"];
/** The output of a local command: it answers the message before it, though no Claude reply follows. */
const COMMAND_OUTPUT = /^\s*<(?:local-command-(?:stdout|stderr)|bash-stdout|bash-stderr)>/;

/** The user's text of one line, or null when it is no user message (command output, reminders, empty). */
function userText(raw: string, typed = false): string | { notice: string } | null {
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
  if (text === "" || (!typed && DROPPED_WRAPPERS.some((w) => text.startsWith(w)))) return null; // `typed`: the line says a human typed it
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
  /** The line offset of each item, parallel to `items`. */
  readonly at: number[] = [];
  private readonly tools = new Map<string, number>();
  private line = 0;
  private n = 0;
  private unreplied = false; // a step's result stands there and Claude has said or done nothing since
  private unrepliedBeforeUser = false;
  private ended = false; // Claude ended the turn itself (`stop_reason`), whatever it wrote
  private endedBeforeUser = false;
  private readonly local = new Set<number>(); // indexes of the user items that are a local command which printed

  /** The next items belong to the line at this byte offset. */
  startLine(at: number): void { this.line = at; this.n = 0; }

  private id(): string { this.at.push(this.line); return historyId(this.line, this.n++); }

  notice(text: string): void { this.items.push({ kind: "notice", id: this.id(), text, level: "info" }); }

  /** Claude replied, or the user stopped the turn (that reads as its own notice): no result is waiting any more. */
  replied(): void { this.unreplied = false; }

  /** A local command printed something: it is answered, and it leaves the turn around it as it was. */
  localOutput(): void {
    let i = this.items.length - 1;
    while (this.items[i]?.kind === "notice") i--;
    if (this.items[i]?.kind !== "user") return;
    this.local.add(i);
    this.unreplied ||= this.unrepliedBeforeUser; // a step's result may have come in between
    this.ended ||= this.endedBeforeUser;
  }

  user(text: string, ts: number, images: string[] = []): void {
    this.unrepliedBeforeUser = this.unreplied;
    this.endedBeforeUser = this.ended;
    this.unreplied = false;
    this.ended = false;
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
    this.items.push({ kind: "tool", id: this.id(), name, input: big ? {} : rec, status: "running", ...(big ? { inputDropped: true } : {}) });
    if (useId !== "") this.tools.set(useId, this.items.length - 1);
  }

  /** A result whose call is not in this read (it fell before the cut) is dropped, never shown as an orphan (E-3). */
  turnEnded(): void { this.ended = true; this.unreplied = false; }

  result(useId: string, content: unknown, isError: boolean): void {
    this.unreplied = true;
    this.ended = false;
    const at = this.tools.get(useId);
    const item = at === undefined ? undefined : this.items[at];
    if (item?.kind !== "tool" || item.status !== "running") return;
    const { text, truncated } = clipBytes(resultText(content), CHAT_LIMITS.toolResultBytes);
    item.status = isError ? "error" : "done";
    item.result = text;
    if (truncated) item.truncated = true;
  }

  /**
   * The agent an agent call started, from the `toolUseResult` of its result line: a finished task with the
   * agent's id, so the detail can ask for its recent steps also after a reload.
   */
  agent(useId: string, info: unknown, isError: boolean): void {
    const at = this.tools.get(useId);
    const item = at === undefined ? undefined : this.items[at];
    if (item?.kind !== "tool" || (item.name !== "Agent" && item.name !== "Task") || !isRec(info)) return;
    const id = str(info.agentId);
    if (!AGENT_ID_RE.test(id)) return;
    const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const kind = str(info.agentType) || str(item.input.subagent_type);
    const [toolUses, totalTokens, durationMs] = [num(info.totalToolUseCount), num(info.totalTokens), num(info.totalDurationMs)];
    item.task = {
      taskId: id, type: "agent", description: str(item.input.description), status: isError ? "failed" : "completed",
      ...(kind ? { subagentType: kind } : {}), ...(toolUses !== undefined ? { toolUses } : {}),
      ...(totalTokens !== undefined ? { totalTokens } : {}), ...(durationMs !== undefined ? { durationMs } : {}),
    };
  }

  /** The last turn is cut off: a step without a result or without a reply to it, or a message of the user that nothing answered. */
  cutOff = false;

  private lastTurnCutOff(): boolean {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]!;
      if (item.kind === "thinking") continue; // thinking alone is no answer
      if (item.kind === "tool") { if (item.status === "running") return true; continue; }
      if (item.kind === "notice" && item.text === COMPACTED_TEXT) continue; // a compaction is no answer either
      if (item.kind === "user" && this.local.has(i)) continue; // a local command says nothing about the turn around it
      // A message with a step after it is not judged here (`unreplied` is).
      return item.kind === "user" && !this.items.slice(i + 1).some((x) => x.kind === "tool");
    }
    return false;
  }

  /**
   * A call without a result: at the end of the file it was cut off (the error state, like a live interrupted
   * turn, E-10); in an older section its result is elsewhere, so it is finished and says so, never failed.
   */
  finish(endsAtFileEnd: boolean): void {
    if (endsAtFileEnd) this.cutOff = !this.ended && (this.lastTurnCutOff() || this.unreplied); // before the loop below settles the open calls
    for (const i of this.items) {
      if (i.kind !== "tool" || i.status !== "running") continue;
      if (endsAtFileEnd) i.status = "error";
      else { i.status = "done"; i.resultMissing = true; }
    }
  }
}

function addUser(b: Builder, o: Rec, now: number, typed = false): void {
  const content = (o.message as Rec | undefined)?.content;
  const ts = Date.parse(str(o.timestamp));
  const when = Number.isNaN(ts) ? now : ts;
  const emit = (raw: string): void => {
    if (COMMAND_OUTPUT.test(raw)) b.localOutput();
    const t = userText(raw, typed);
    if (typeof t === "string") { const { text: body, images } = splitAttached(t); b.user(body, when, images); }
    else if (t) { b.replied(); b.notice(t.notice); }
  };
  if (typeof content === "string") return emit(content);
  if (!Array.isArray(content)) return;
  const texts: string[] = [];
  // `toolUseResult` describes ONE result: trusted only when the line carries exactly one (as core/session-info does).
  const single = content.filter((blk) => isRec(blk) && blk.type === "tool_result").length === 1;
  for (const blk of content) {
    if (!isRec(blk)) continue;
    if (blk.type === "tool_result") {
      b.result(str(blk.tool_use_id), blk.content, blk.is_error === true);
      if (single) b.agent(str(blk.tool_use_id), o.toolUseResult, blk.is_error === true);
    }
    else if (blk.type === "text") texts.push(str(blk.text));
    else if (blk.type === "image") texts.push(IMAGE_MARKER); // the picture itself is never sent
  }
  if (texts.length > 0) emit(texts.join("\n"));
}

/** The stop reasons with which Claude ends a turn itself. */
const TURN_ENDS = ["end_turn", "stop_sequence"];

function addAssistant(b: Builder, o: Rec): void {
  if (TURN_ENDS.includes(str((o.message as Rec | undefined)?.stop_reason))) b.turnEnded();
  const content = (o.message as Rec | undefined)?.content;
  if (typeof content === "string") { b.replied(); return b.text("assistant_text", content); }
  if (!Array.isArray(content)) return;
  if (content.some((blk) => isRec(blk) && (blk.type === "text" || blk.type === "tool_use"))) b.replied();
  for (const blk of content) {
    if (!isRec(blk)) continue;
    if (blk.type === "text") b.text("assistant_text", str(blk.text));
    else if (blk.type === "thinking") b.text("thinking", str(blk.thinking));
    else if (blk.type === "tool_use") b.tool(str(blk.id), str(blk.name), blk.input);
  }
}

export interface MappedHistory {
  items: ChatItem[];
  /** Set when the item limit cut lines off: the offset of the first line that was kept. */
  cutAt: number | null;
  /** The lines reach the end of the file and the last turn there was cut off. */
  interrupted: boolean;
}

/** Drop whole oldest lines until at most `max` items remain; at least one line always stays. */
function capByLine(items: ChatItem[], at: number[], max: number): Omit<MappedHistory, "interrupted"> {
  if (items.length <= max) return { items, cutAt: null };
  let from = items.length - max;
  while (from < items.length && at[from - 1] === at[from]) from++; // the line straddles the limit: it goes as a whole
  if (from === items.length) from = at.indexOf(at[items.length - 1]!); // ...unless it is the last one
  return from === 0 ? { items, cutAt: null } : { items: items.slice(from), cutAt: at[from]! };
}

/** Parsed JSONL lines to chat items, oldest first. Lines that cannot be understood are skipped (AC-5). */
export function mapHistory(lines: readonly HistoryLine[], opts: HistoryOptions = {}): MappedHistory {
  const now = opts.now ?? Date.now();
  const b = new Builder();
  for (const { at, value: o } of lines) {
    if (!isRec(o) || o.isSidechain === true || o.isMeta === true || o.isCompactSummary === true) continue; // E-1
    b.startLine(at);
    if (o.type === "user") addUser(b, o, now);
    else if (o.type === "assistant") addAssistant(b, o);
    else if (o.type === "attachment") { // a message picked up mid-turn is no `user` line (T-16)
      const content = queuedUserContent(o.attachment);
      if (content !== null) addUser(b, { timestamp: o.timestamp, message: { content } }, now, saysHuman(o.attachment));
    }
    else if (o.type === "system" && o.subtype === "compact_boundary") b.notice(COMPACTED_TEXT);
    else if (o.type === "system" && o.subtype === "local_command" && typeof o.content === "string") { // a local slash command of a newer CLI: the typed command (E-2)
      const t = userText(o.content);
      if (COMMAND_OUTPUT.test(o.content)) b.localOutput();
      if (typeof t === "string") b.user(t, Number.isNaN(Date.parse(str(o.timestamp))) ? now : Date.parse(str(o.timestamp)));
    }
  }
  b.finish(opts.endsAtFileEnd ?? true);
  return { ...capByLine(b.items, b.at, opts.maxItems ?? HISTORY_ITEM_CAP), interrupted: b.cutOff };
}
