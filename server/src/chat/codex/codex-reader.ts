/*
 * codex-reader.ts — what `codex app-server` prints becomes changes of the chat's session (FR-01.86). A line that
 * breaks the contract ends the chat with a notice; it never leaves it half open.
 */
import type { ChatReader } from "../chat-driver.js";
import type { SessionSignal } from "../chat-reducer.js";
import type { ChatSession } from "../chat-session.js";
import { CHAT_LIMITS } from "../chat-limits.js";
import type { ChatItem, ChatUsage } from "../chat-types.js";
import { chatItemsOf } from "./codex-items.js";
import { isObject, parseRpcLine, text, type Json, type RpcMessage } from "./codex-rpc.js";
import type { CodexState } from "./codex-state.js";

const NO_USAGE: ChatUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };

export const contractBroken = (what: string): SessionSignal => ({
  fatal: "chat_cli_incompatible",
  detail: `The Codex app-server answered in a way the chat does not understand (${what.slice(0, 120)}), so the chat was stopped. Use the terminal for this task.`,
});

export class CodexReader implements ChatReader {
  private usage = NO_USAGE;

  constructor(private readonly s: ChatSession, private readonly state: CodexState) {}

  read(line: string): unknown { return parseRpcLine(line); }

  endSession(): void {
    this.state.reset();
    this.usage = NO_USAGE;
  }

  apply(event: unknown): SessionSignal | null {
    if (this.s.isEnded) return null;
    const m = event as RpcMessage;
    if (m.kind === "broken") return contractBroken("an unreadable line");
    if (m.kind === "response") {
      const waiting = this.state.waiting.get(m.id);
      this.state.waiting.delete(m.id);
      if (waiting) {
        if (m.error) waiting.reject(m.error);
        else waiting.resolve(m.result ?? {});
      } else if (m.error && String(m.id).startsWith("turn-")) this.turnRefused(m.error.message);
      else if (m.error && String(m.id).startsWith("steer-")) this.s.addNotice(`Codex did not take the message: ${m.error.message.slice(0, 200)}`, "warn");
      return null;
    }
    if (m.kind === "request") return this.state.requests.receive(this.s, m.id, m.method, m.params, this.state.write) ? null : contractBroken(m.method);
    return this.notification(m.method, m.params);
  }

  private notification(method: string, p: Json): SessionSignal | null {
    switch (method) {
      case "turn/started": {
        const id = isObject(p.turn) ? text(p.turn.id) : null;
        if (id === null) return contractBroken(method);
        this.state.turnId = id;
        this.s.controls.stopped = false;
        this.s.setStatus("running");
        return null;
      }
      case "item/started": return this.item(p, false);
      case "item/completed": return this.item(p, true);
      case "item/agentMessage/delta": return this.delta(p, "assistant_text", method);
      case "item/reasoning/summaryTextDelta": return this.delta(p, "thinking", method);
      case "thread/tokenUsage/updated": {
        const last = isObject(p.tokenUsage) && isObject(p.tokenUsage.last) ? p.tokenUsage.last : null;
        const n = (x: unknown): number => (typeof x === "number" ? x : 0);
        if (last) this.usage = { inputTokens: n(last.inputTokens), outputTokens: n(last.outputTokens), cacheReadTokens: n(last.cachedInputTokens), cacheCreationTokens: 0 };
        return null;
      }
      case "turn/completed": return this.completed(p);
      case "error":
        if (p.willRetry !== true && isObject(p.error)) this.s.addNotice(`Codex: ${(text(p.error.message) ?? "an error").slice(0, 500)}`, "error");
        return null;
      default: return null; // notifications the chat shows nothing for
    }
  }

  private item(p: Json, completed: boolean): SessionSignal | null {
    const item = isObject(p.item) ? p.item : null;
    if (!item || text(item.id) === null || text(item.type) === null) return contractBroken(completed ? "item/completed" : "item/started");
    if (item.type === "userMessage") {
      // Our own message: Codex started on it. Nothing is added, the session has it already.
      const uuid = text(item.clientId);
      if (uuid && !completed) this.s.msgs.ownReplay({ kind: "user_replay", uuid, isReplay: true, text: null, toolResults: [] } as never);
      return null;
    }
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
    } else if (next.kind === "assistant_text" || next.kind === "thinking") {
      this.s.patch(next.id, next.text === "" ? { done: next.done } : { text: next.text, done: next.done }); // the completed item is authoritative
    }
  }

  private delta(p: Json, kind: "assistant_text" | "thinking", method: string): SessionSignal | null {
    const id = text(p.itemId);
    const piece = text(p.delta);
    if (id === null || piece === null) return contractBroken(method);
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
      this.s.addNotice(`Codex could not finish the turn${why ? `: ${why.slice(0, CHAT_LIMITS.diagnosticSampleChars)}` : "."}`, "error");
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
    this.s.addNotice(`Codex did not take the message: ${why.slice(0, 200)}`, "error");
    this.s.setStatus("idle");
  }

  /** Nothing half-built survives a turn. */
  private close(): void {
    for (const i of this.s.items) {
      if ((i.kind === "assistant_text" || i.kind === "thinking") && !i.done) this.s.patch(i.id, { done: true });
      else if (i.kind === "tool" && i.status === "running") this.s.patch(i.id, { status: "error" });
    }
    this.s.expirePending();
    this.s.clearInterrupts();
    this.state.turnId = null;
  }
}
