/*
 * codex-reader.ts — what `codex app-server` prints becomes changes of the chat's session (FR-01.86). A line that
 * breaks the contract ends the chat with a notice; it never leaves it half open.
 */
import type { ChatReader } from "../chat-driver.js";
import type { SessionSignal } from "../chat-reducer.js";
import type { ChatSession } from "../chat-session.js";
import { CHAT_LIMITS } from "../chat-limits.js";
import { REQ_PREFIX } from "../chat-requests.js";
import type { ChatItem, ChatUsage } from "../chat-types.js";
import { chatItemsOf } from "./codex-items.js";
import { isObject, loosened, parseRpcLine, text, type Json, type RpcId, type RpcMessage } from "./codex-rpc.js";
import type { CodexState, Waiting } from "./codex-state.js";
import { declined } from "./codex-approvals.js";

const CARDS = new Set(["item/commandExecution/requestApproval", "item/fileChange/requestApproval", "item/tool/requestUserInput"]);
const EVENTS = new Set(["turn/started", "turn/completed", "item/started", "item/completed", "item/agentMessage/delta", "item/reasoning/summaryTextDelta", "item/fileChange/patchUpdated", "thread/tokenUsage/updated", "error"]);
const NO_USAGE: ChatUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };

export const contractBroken = (what: string): SessionSignal => ({
  fatal: "chat_cli_incompatible",
  detail: `The Codex app-server answered in a way the chat does not understand (${what.slice(0, 120)}), so the chat was stopped. Use the terminal for this task.`,
});

export class CodexReader implements ChatReader {
  private usage = NO_USAGE;

  constructor(private readonly s: ChatSession, private readonly state: CodexState) {}

  read(line: string): unknown { return parseRpcLine(line); }

  /** A line that was dropped for its size may have been anything, an answer or a request: the chat cannot go on. */
  oversize(): SessionSignal { return contractBroken("a line over the size limit"); }

  endSession(): void {
    this.state.reset();
    this.usage = NO_USAGE;
  }

  /** Whatever a child line makes go wrong here ends the chat; it never takes the server with it or leaves the chat half. */
  apply(event: unknown): SessionSignal | null {
    if (this.s.isEnded) return null;
    try {
      return this.message(event as RpcMessage);
    } catch {
      return contractBroken("a line that could not be applied");
    }
  }

  private message(m: RpcMessage): SessionSignal | null {
    if (m.kind === "broken") return contractBroken("an unreadable line");
    if (m.kind === "response") {
      const waiting = this.state.waiting.get(m.id);
      this.state.waiting.delete(m.id);
      if (waiting) return this.answered(String(m.id), waiting, m);
      if (!m.error) return null;
      const id = String(m.id);
      if (id.startsWith("int-")) { if (this.s.interruptOutstanding) this.stopRefused(m.error.message); }
      else if (!this.state.sent.delete(id)) return null;
      else if (id.startsWith("turn-")) this.turnRefused(m.error.message);
      else this.state.notice(this.s, `Codex did not take the message: ${m.error.message}`, "error", true);
      return null;
    }
    if (m.kind === "request") return this.request(m.id, m.method, m.params);
    return this.notification(m.method, m.params);
  }

  /** An answer `open()` waits for. The thread's answer says what Codex will really do: never looser than asked. */
  private answered(id: string, waiting: Waiting, m: { result?: Json; error?: { message: string } }): SessionSignal | null {
    if (m.error) {
      waiting.reject(m.error);
      return null;
    }
    const result = m.result ?? {};
    if (id.startsWith("thread-")) {
      const loose = loosened(result);
      if (loose) {
        waiting.reject({ message: loose });
        return { fatal: "bypass_detected", detail: `Codex did not take over how the chat makes it ask before it acts (${loose}), so the chat was stopped. Use the terminal for this task.` };
      }
      // Set here and not after the await: the next line may already be an event of this thread.
      this.state.threadId = isObject(result.thread) ? text(result.thread.id) : null;
      this.state.model = text(result.model) || this.state.model;
    }
    waiting.resolve(result);
    return null;
  }

  private request(id: RpcId, method: string, p: Json): SessionSignal | null {
    // Before anything else: a used id ends the chat, so no card can answer the same id a second time.
    if (!this.state.requests.claim(id)) {
      this.state.write(declined(id, method));
      return contractBroken("a request id was used twice");
    }
    // A card stands for this thread's running turn only, and none after Stop; anyone else's request is a no.
    const ours = typeof p.turnId === "string" && p.turnId === this.state.turnId && p.threadId === this.state.threadId;
    if (CARDS.has(method) && (!ours || this.s.controls.stopped)) {
      this.state.write(declined(id, method));
      return null;
    }
    const broken = this.state.requests.receive(this.s, id, method, p, this.state.write, (t) => this.state.notice(this.s, t, "warn"));
    return broken === null ? null : contractBroken(broken);
  }

  private stopRefused(why: string): void {
    this.state.requests.declineOpen(this.state.write); // Stop withdrew their cards, and Codex still waits
    this.s.clearInterrupts();
    this.s.controls.stopped = false;
    this.state.notice(this.s, `Codex did not stop the turn: ${why}. Press Stop again.`, "error", true);
  }

  private notification(method: string, p: Json): SessionSignal | null {
    if (EVENTS.has(method) && typeof p.threadId !== "string") return contractBroken(method);
    if (this.foreign(method, p)) return null;
    switch (method) {
      case "turn/started": {
        const id = isObject(p.turn) ? text(p.turn.id) : null;
        if (id === null) return contractBroken(method);
        this.state.turnId = id;
        this.s.controls.stopped = false;
        this.s.setStatus("running");
        return null;
      }
      case "item/fileChange/patchUpdated": return this.state.requests.noteChanges(text(p.itemId) ?? "", p.changes) ? null : contractBroken("the files of a change that waits for approval changed");
      case "item/started": return this.item(p, false);
      case "item/completed": return this.item(p, true);
      case "item/agentMessage/delta": return this.delta(p, "assistant_text", method);
      case "item/reasoning/summaryTextDelta": return this.delta(p, "thinking", method);
      case "thread/tokenUsage/updated": {
        const last = isObject(p.tokenUsage) && isObject(p.tokenUsage.last) ? p.tokenUsage.last : null;
        const n = (x: unknown): number => (typeof x === "number" ? x : 0);
        if (typeof last?.inputTokens === "number") {
          this.state.contextTokens = last.inputTokens; // cached input is part of it
          this.state.compacted = false;
        }
        if (last) this.usage = { inputTokens: n(last.inputTokens), outputTokens: n(last.outputTokens), cacheReadTokens: n(last.cachedInputTokens), cacheCreationTokens: 0 };
        return null;
      }
      case "turn/completed": return this.completed(p);
      case "error":
        if (p.willRetry !== true && isObject(p.error)) this.state.notice(this.s, `Codex: ${text(p.error.message) ?? "an error"}`, "error");
        return null;
      default: return null; // notifications the chat shows nothing for
    }
  }

  /** An event of another thread, or of another turn than the running one, changes nothing here. */
  private foreign(method: string, p: Json): boolean {
    if (!EVENTS.has(method)) return false;
    if (p.threadId !== this.state.threadId) return true;
    const turn = isObject(p.turn) ? p.turn.id : p.turnId;
    if (typeof turn !== "string") return false; // no turn id at all: the method's own check says so
    return method === "turn/started" ? this.state.turnId !== null && turn !== this.state.turnId : turn !== this.state.turnId;
  }

  private item(p: Json, completed: boolean): SessionSignal | null {
    const item = isObject(p.item) ? p.item : null;
    const what = completed ? "item/completed" : "item/started";
    if (!item || text(item.id) === null || text(item.type) === null || (item.id as string).startsWith(REQ_PREFIX)) return contractBroken(what); // `req:` is the cards' own
    if (item.type === "fileChange" && !this.state.requests.noteChanges(item.id as string, item.changes)) return contractBroken("the files of a change that waits for approval changed");
    if (item.type === "userMessage") {
      // Our own message: Codex started on it. Nothing is added, the session has it already.
      const uuid = text(item.clientId);
      if (uuid && !completed) this.s.msgs.ownReplay({ kind: "user_replay", uuid, isReplay: true, text: null, toolResults: [] } as never);
      return null;
    }
    if (item.type === "contextCompaction" && completed) this.state.compacted = true;
    for (const next of chatItemsOf(item, this.s.now())) {
      const open = next.kind === "assistant_text" || next.kind === "thinking" ? { ...next, done: completed, text: completed ? next.text : "" } : next;
      this.put(open as ChatItem);
    }
    return null;
  }

  private put(next: ChatItem): void {
    const had = this.s.getItem(next.id);
    if (!had) return this.s.add(next);
    if (next.kind === "tool" && had.kind === "tool") {
      if (next.status === "running") return;
      this.s.patch(next.id, { input: next.input, status: next.status, ...(next.result !== undefined ? { result: next.result } : {}), ...(next.truncated ? { truncated: true } : {}) });
    } else if ((next.kind === "assistant_text" || next.kind === "thinking") && had.kind === next.kind) {
      this.s.patch(next.id, next.text === "" ? { done: next.done } : { text: next.text, done: next.done }); // the completed item is authoritative
    }
  }

  private delta(p: Json, kind: "assistant_text" | "thinking", method: string): SessionSignal | null {
    const id = text(p.itemId);
    const piece = text(p.delta);
    if (id === null || piece === null || id.startsWith(REQ_PREFIX)) return contractBroken(method);
    if (!this.s.getItem(id)) this.s.add({ kind, id, text: "", done: false });
    if (piece !== "") this.s.patch(id, {}, piece);
    return null;
  }

  private completed(p: Json): SessionSignal | null {
    const turn = isObject(p.turn) ? p.turn : null;
    const status = turn ? text(turn.status) : null;
    if (!turn || status === null) return contractBroken("turn/completed");
    if (status === "failed") {
      const why = isObject(turn.error) ? text(turn.error.message) : null;
      this.state.notice(this.s, `Codex could not finish the turn${why ? `: ${why.slice(0, CHAT_LIMITS.diagnosticSampleChars)}` : "."}`, "error", true);
    }
    this.close();
    this.s.turnEnded();
    this.s.msgs.takeBack.turnEnded();
    this.s.emit({ type: "turn_end", ok: status === "completed", subtype: status === "completed" ? "success" : status, usage: this.usage, costUsd: null, durationMs: typeof turn.durationMs === "number" ? turn.durationMs : null });
    this.s.setStatus("idle");
    return null;
  }

  private turnRefused(why: string): void {
    this.close();
    this.s.turnEnded();
    this.state.notice(this.s, `Codex did not take the message: ${why}`, "error", true);
    this.s.setStatus("idle");
  }

  /** Nothing half-built survives a turn. */
  private close(): void {
    for (const i of this.s.items) {
      if ((i.kind === "assistant_text" || i.kind === "thinking") && !i.done) this.s.patch(i.id, { done: true });
      else if (i.kind === "tool" && i.status === "running") this.s.patch(i.id, { status: "error" });
    }
    this.s.expirePending();
    this.state.requests.endTurn();
    this.s.clearInterrupts();
    this.state.turnId = null;
  }
}
