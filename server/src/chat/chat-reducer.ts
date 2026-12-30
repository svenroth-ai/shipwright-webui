/*
 * chat-reducer.ts — turns what the CLI printed (typed CliEvents from
 * chat-protocol.ts) into chat items and frames on a ChatSession (FR-01.86,
 * AC-3, AC-4, AC-5, AC-12).
 *
 * Streaming: `content_block_start` opens an item whose id is stable
 * (`<message id>:<block index>`, a tool's own `tool_use_id`), deltas append to
 * it, and the complete `assistant` line that follows is authoritative: it
 * finalises the streamed item (or creates it when nothing streamed). A pending
 * permission, question or plan is keyed `req:<request_id>`; the stdin answer
 * carries the raw request id (chat-requests.ts).
 */
import { randomUUID } from "node:crypto";

import { readCommands } from "./chat-commands.js";
import { isContinueText } from "./chat-continue-text.js";
import { readModels } from "./chat-models.js";
import { pictureJobsOf } from "./chat-picture-calls.js";
import { takePictures } from "./chat-picture-live.js";
import { SESSION_SWITCHED_TEXT } from "./chat-end-text.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import type { CliAssistantBlock, CliEvent } from "./chat-protocol.js";
import type { ChatSession } from "./chat-session.js";
import { REQ_PREFIX } from "./chat-requests.js";
import { fromTheUser, RemoteTurn } from "./chat-reducer-remote.js";
import { TaskLinker } from "./chat-reducer-task.js";
import type { ChatQuestion } from "./chat-types.js";

export interface SessionSignal {
  fatal: "bypass_detected" | "chat_cli_incompatible" | "session_switched";
  detail: string;
}

/** A tool input still being assembled is kept to this size; a larger one is cut and then fails to parse (the item keeps its empty input). */
const MAX_TOOL_JSON_CHARS = 1024 * 1024;

export class CliEventReducer {
  private curMsg = "";
  /** text/thinking item ids opened by streaming, per message, in order, with whether the assistant line finalised them. */
  private readonly streamed = new Map<string, { id: string; kind: "assistant_text" | "thinking"; final: boolean }[]>();
  private readonly blockItem = new Map<string, string>();
  private readonly toolJson = new Map<string, string>();
  private fallbackIds = 0;
  private readonly tasks = new TaskLinker();
  private readonly remote = new RemoteTurn();

  constructor(private readonly s: ChatSession) {}

  handle(ev: CliEvent): SessionSignal | null {
    // A started acknowledgement can still settle delivery while the child
    // closes. Its buffered output must not repopulate a retired inventory.
    if (this.s.isEnded && ev.kind !== "remote_command" && !(ev.kind === "user_replay" && !ev.toolResults.length)) return null;
    switch (ev.kind) {
      case "init": return this.onInit(ev);
      case "mode_status":
        if (ev.permissionMode === "bypassPermissions") return { fatal: "bypass_detected", detail: "The CLI reports the bypassPermissions mode; chat never runs in it, the session was stopped." };
        this.s.setConfirmed(null, ev.permissionMode, null); // an unknown mode becomes null, as on init
        this.s.st.setCompacting(ev.compacting); // the same line may name both (R-6)
        return null;
      case "compaction": this.s.st.setCompacting(ev.on); return null; // a line with another or no status clears it
      case "stream": this.onStream(ev.event); return null;
      case "assistant": this.onAssistant(ev.messageId, ev.blocks); return null;
      case "user_replay": this.onUserReplay(ev); return null;
      case "compact_boundary": this.s.st.setCompacting(false); this.s.addNotice("Conversation compacted"); return null; // the summary itself never becomes an item (E-9)
      case "permission_request": this.onRequest(ev); return null;
      case "control_response": this.onControlResponse(ev); return null;
      case "result": this.onResult(ev); return null;
      case "remote_command": if (!this.s.msgs.lifecycle(ev.uuid, ev.state)) this.remote.announce(ev.uuid, ev.state); return null; // our own uuids are never a phone message (T-1); the connection state itself never reaches the reducer (chat-remote.ts)
      case "remote_state": return null;
      case "task": this.tasks.apply(this.s, ev); return null;
      case "background_tasks": this.s.st.setBackground(ev.tasks); return null;
      case "activity": if (ev.text === null || this.s.isRunning) this.s.st.setActivity(ev.text); return null; // a text between turns would be stale at the next one (C-5)
      case "request_withdrawn": this.onWithdrawn(ev.requestId); return null;
      case "published": this.addSourced(this.s.st.publishedNotice(ev)); return null;
      case "cli_notice": this.addSourced(this.s.st.cliNotice(ev)); return null;
      case "diagnostic": this.s.noteUnknown(ev.reason, ev.sample); return null;
      case "ignored": return null;
    }
  }

  private onInit(ev: Extract<CliEvent, { kind: "init" }>): SessionSignal | null {
    if (ev.model === null || ev.permissionMode === null || ev.sessionId === null) {
      return { fatal: "chat_cli_incompatible", detail: "The CLI's init message does not have the expected shape (model, permissionMode, session_id)." };
    }
    if (ev.permissionMode === "bypassPermissions") {
      return { fatal: "bypass_detected", detail: "The CLI reports the bypassPermissions mode; chat never runs in it, the session was stopped." };
    }
    // The task is bound to ONE session id (architecture rule 2): a start line with another one (after /clear, say) ends the chat (E-7).
    if (this.s.boundSessionId !== null && ev.sessionId !== this.s.boundSessionId) return { fatal: "session_switched", detail: SESSION_SWITCHED_TEXT };
    this.s.tools.init(ev);
    this.s.setConfirmed(ev.model, ev.permissionMode, ev.sessionId);
    this.s.cmds.setTerminal(ev.terminalCommands ?? []); // the start line says which commands only work in the terminal
    this.s.st.setActivity(null); // a new turn starts without the last one's text (C-5)
    this.s.controls.stopped = false; // a stop belongs to the turn it was written in
    this.s.setStatus("running");
    return null;
  }

  private onStream(e: Extract<CliEvent, { kind: "stream" }>["event"]): void {
    if (e.type === "message_start") {
      this.curMsg = e.messageId ?? "";
      this.streamed.set(this.curMsg, []);
      return;
    }
    const key = `${this.curMsg}:${e.index ?? 0}`;
    if (e.type === "content_block_start" && e.blockType !== undefined) {
      if (e.blockType === "tool_use") {
        const id = e.toolUseId ?? "";
        if (id === "" || this.s.getItem(id)) return;
        this.s.tools.call(id, e.toolName ?? "");
        this.blockItem.set(key, id);
        this.toolJson.set(id, "");
        this.s.add({ kind: "tool", id, name: e.toolName ?? "", input: {}, status: "running" });
        return;
      }
      const kind = e.blockType === "text" ? "assistant_text" : "thinking";
      this.blockItem.set(key, key);
      this.streamedOf(this.curMsg).push({ id: key, kind, final: false });
      this.s.add({ kind, id: key, text: "", done: false });
      return;
    }
    if (e.type === "content_block_delta" && e.delta) {
      const id = this.blockItem.get(key);
      if (id === undefined) return;
      if (e.delta.kind === "input_json") {
        const sofar = this.toolJson.get(id) ?? "";
        if (sofar.length < MAX_TOOL_JSON_CHARS) this.toolJson.set(id, sofar + e.delta.text);
      }
      else if (e.delta.text !== "") this.s.patch(id, {}, e.delta.text);
      return;
    }
    if (e.type === "content_block_stop") {
      const id = this.blockItem.get(key);
      const item = id === undefined ? undefined : this.s.getItem(id);
      if (!item) return;
      if (item.kind === "tool") {
        const parsed = parseObject(this.toolJson.get(item.id) ?? "");
        this.toolJson.delete(item.id); // the assembly buffer is released once the input is parsed (E-13)
        if (parsed) this.s.patch(item.id, { input: parsed });
      } else this.s.patch(item.id, { done: true });
      this.blockItem.delete(key);
    }
  }

  /** Drop every per-turn assembly structure (result, end; an interrupt does not, the turn keeps printing until its result): nothing half-built survives a turn. */
  reset(): void {
    this.toolJson.clear();
    this.blockItem.clear();
    this.streamed.clear();
  }

  /** The session ended or restarted: no task link survives (R-10); a turn's end does not call this. */
  endSession(): void {
    this.tasks.clear();
    this.remote.clear();
    this.reset();
  }

  private streamedOf(msg: string) {
    let list = this.streamed.get(msg);
    if (!list) this.streamed.set(msg, (list = []));
    return list;
  }

  /** The complete assistant line is authoritative: finalise the streamed items or create them. */
  private onAssistant(messageId: string, blocks: CliAssistantBlock[]): void {
    const list = this.streamedOf(messageId);
    for (const b of blocks) {
      if (b.type === "tool_use") {
        const ex = this.s.getItem(b.id);
        if (!ex || ex.kind === "tool" && ex.status === "running") this.s.tools.call(b.id, b.name);
        if (ex) this.s.patch(b.id, { input: b.input });
        else if (b.id !== "") this.s.add({ kind: "tool", id: b.id, name: b.name, input: b.input, status: "running" });
        continue;
      }
      const kind = b.type === "text" ? "assistant_text" : "thinking";
      const open = list.find((x) => x.kind === kind && !x.final);
      if (open) {
        open.final = true;
        const item = this.s.getItem(open.id);
        const same = item !== undefined && (item.kind === "assistant_text" || item.kind === "thinking") && item.text === b.text;
        this.s.patch(open.id, same || b.text === "" ? { done: true } : { text: b.text, done: true });
      } else if (b.text !== "" || kind === "thinking") {
        const id = `${messageId || "m"}:a${this.fallbackIds++}`;
        list.push({ id, kind, final: true });
        this.s.add({ kind, id, text: b.text, done: true });
      }
    }
  }

  private onUserReplay(ev: Extract<CliEvent, { kind: "user_replay" }>): void {
    for (const r of ev.toolResults) {
      const t = this.s.getItem(r.toolUseId);
      if (!t || t.kind !== "tool") continue;
      // Read before the result patch: the budget may stub the input of a finished call. A call that had ended (turn over, chat ended) gives nothing.
      const jobs = t.status === "running" ? pictureJobsOf({ itemId: t.id, toolUseId: t.id, name: t.name, input: t.input }, r.isError, r.images) : [];
      if (t.status === "running") this.s.tools.result(r);
      this.s.setToolResult(t.id, r.content, r.isError);
      takePictures(this.s, jobs); // the result goes out first; the pictures follow in their own patch
    }
    if (ev.toolResults.length > 0) return;
    if (this.s.msgs.ownReplay(ev)) return; // our own message: matched by its uuid, never by text and never a phone message (T-1)
    const text = (ev.text ?? "").slice(0, CHAT_LIMITS.textChars);
    if (this.remote.takes(ev)) { // from another device: no ledger (R-7)
      const id = `u-${randomUUID()}`;
      if (!fromTheUser(ev)) this.s.msgs.generated.add(id); // shown like any other, but it does not count as a message of the user
      this.s.add({ kind: "user", id, text, ts: Date.now(), remote: true, ...(isContinueText(text.trim()) ? { continued: true } : {}) });
    } else if (ev.uuid === undefined || !this.s.msgs.honoursUuids) this.s.userLine(ev.isReplay !== false, ev.text); // the CLI replays a user message when it starts on it (E-10)
  }

  private onRequest(ev: Extract<CliEvent, { kind: "permission_request" }>): void {
    const id = `${REQ_PREFIX}${ev.requestId}`; // never collides with a tool_use id or a message id
    if (this.s.getItem(id)) return; // item ids stay unique: a repeated request id adds nothing, pending or decided
    const mark = this.remote.active ? { remote: true as const } : {}; // raised in a turn another device started (R-8)
    if (ev.toolName === "AskUserQuestion") {
      const raw = ev.input.questions;
      this.s.add({ kind: "question", id, questions: Array.isArray(raw) ? (raw as ChatQuestion[]).slice(0, 10) : [], state: "pending", ...mark });
    } else if (ev.toolName === "ExitPlanMode") {
      this.s.add({ kind: "plan", id, plan: typeof ev.input.plan === "string" ? ev.input.plan.slice(0, CHAT_LIMITS.toolResultBytes) : "", input: ev.input, state: "pending", ...mark });
    } else {
      this.s.tools.request(id, ev.toolName, ev.toolUseId);
      this.s.add({ kind: "permission", id, toolName: ev.toolName, input: ev.input, state: "pending", ...(ev.description ? { description: ev.description } : {}), ...(ev.suggestions ? { suggestions: ev.suggestions } : {}), ...mark });
    }
  }

  /** The CLI took a request back: an open one can no longer be answered; anything else is left as it is (W-b). */
  private onWithdrawn(requestId: string): void {
    const item = this.s.getItem(`${REQ_PREFIX}${requestId}`);
    if (item && (item.kind === "permission" || item.kind === "question" || item.kind === "plan") && item.state === "pending") this.s.patch(item.id, { state: "withdrawn" });
  }

  private addSourced(notice: { text: string; href?: string } | null): void {
    if (notice) this.s.addNotice(notice.text, "info", notice.href);
  }

  private onControlResponse(ev: Extract<CliEvent, { kind: "control_response" }>): void {
    if (this.s.tools.answer(ev)) return;
    if (this.s.msgs.takeBack.answer(ev)) return; // asked first (T-8)
    const asked = this.s.cmds.take(ev.requestId); // the command list (E-1, E-2): only a valid array inside the window counts
    if (asked !== "none") {
      const set = asked === "ok" && ev.ok ? readCommands(ev.response) : null; // anything else means "no list" and changes nothing
      if (set) this.s.cmds.set(set, true);
      const models = asked === "ok" && ev.ok ? readModels(ev.response) : null;
      if (models) this.s.st.setModels(models);
      return;
    }
    const kind = this.s.takeControl(ev.requestId); // anything else is the CLI echoing one of our own answers
    if (kind === undefined || kind === "interrupt") return;
    if (!ev.ok) {
      this.s.addNotice(`The CLI did not accept the change of the ${kind}${ev.error ? `: ${ev.error}` : ""}.`, "warn");
      return;
    }
    const value = kind === "model" ? ev.response?.model : ev.response?.mode;
    if (typeof value === "string") this.s.setConfirmed(kind === "model" ? value : null, kind === "mode" ? value : null, null);
  }

  private onResult(ev: Extract<CliEvent, { kind: "result" }>): void {
    this.s.tools.finish();
    const ok = !ev.isError && ev.subtype === "success";
    for (const i of this.s.items) {
      if ((i.kind === "assistant_text" || i.kind === "thinking") && !i.done) this.s.patch(i.id, { done: true });
      else if (i.kind === "tool" && i.status === "running" && i.task?.status !== "running") this.s.patch(i.id, { status: "error" }); // a task that still runs outlives its turn: its own line settles the item (X-3)
    }
    // Queued user messages stay flagged: the CLI has not started on them; they clear on their replay and on end.
    if (this.remote.endTurn()) this.s.msgs.ledger.remoteTurnEnded();
    else this.s.turnEnded(ev.localCommand ?? null); // a turn without a replayed user line confirms its own message (E-10); a remote turn confirms nothing local (R-7)
    this.s.msgs.takeBack.turnEnded(); // after the ledger: what still waits is kept
    this.s.expirePending(); // nothing can be answered once the turn is over
    this.reset();
    this.s.clearInterrupts();
    this.s.st.setActivity(null); // a running task outlives its turn, what Claude says it is doing does not
    this.s.st.setCompacting(false);
    this.s.emit({ type: "turn_end", ok, subtype: ev.subtype, usage: ev.usage, costUsd: ev.costUsd, durationMs: ev.durationMs });
    this.s.setStatus("idle");
  }
}

function parseObject(json: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(json);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
