/*
 * chat-manager-child.ts — what the manager does with a chat child's output, exit and pipe faults (FR-01.86). Split out of chat-manager.ts.
 */
import type { SessionSignal } from "./chat-reducer.js";
import { logNotContinued } from "./chat-continue-log.js";
import type { ChatLifecycle } from "./chat-lifecycle.js";
import type { Entry } from "./chat-manager-entry.js";
import type { CliEvent } from "./chat-protocol.js";
import { redactAddresses } from "./chat-redact.js";
import type { ChatRemote } from "./chat-remote.js";

export interface ChildPorts {
  now(): number;
  remote: ChatRemote;
  lifecycle: ChatLifecycle;
  /** This server's own child of the task exited (chat-own-exit.ts). */
  recordExit(taskId: string): void;
  kill(e: Entry): void;
  discard(e: Entry): void;
}

export interface ChildCallbacks {
  onLine(e: Entry, line: string): void;
  onOversize(e: Entry, bytes: number): void;
  onExit(e: Entry, info: { code: number | null; signal: NodeJS.Signals | null; stderrTail: string }): void;
  onFault(e: Entry, err: Error): void;
}

export function childCallbacks(p: ChildPorts): ChildCallbacks {
  const fatal = (e: Entry, signal: SessionSignal): void => {
    e.session.end(signal.fatal, signal.detail);
    p.lifecycle.ended(e, signal.fatal);
    p.kill(e);
  };
  return {
    onOversize(e, bytes) {
      const signal = e.session.oversize();
      if (signal) fatal(e, signal);
      else e.session.noteUnknown("line over the size limit", `${bytes} bytes`);
    },
    onLine(e, line) {
      const ev = e.session.read(line);
      if (e.session.driver.capabilities.remoteControl && p.remote.handle(e.taskId, ev as CliEvent)) return; // Remote Control's lines never reach the reducer, and never count as activity (R-3, R-5)
      e.lastActivity = p.now();
      const signal = e.session.feed(ev);
      p.lifecycle.sync(e); // a confirmed mode or model goes into the record
      if (signal) fatal(e, signal);
    },
    onExit(e, info) {
      p.recordExit(e.taskId);
      p.remote.onExit(e.taskId);
      const tail = redactAddresses(info.stderrTail).trim().slice(-400); // redact first, then cut: an address that straddles the cut must not leak its tail
      e.session.end("process_ended", `The ${e.session.driver.client === "codex" ? "Codex" : "Claude"} process ended (${info.signal ?? `exit code ${info.code}`}).${tail ? ` ${tail}` : ""}`);
      const reason = e.session.meta().endedReason ?? "process_ended"; // an earlier end (a fault, say) keeps its reason
      p.lifecycle.ended(e, reason, reason === "process_ended" ? info : undefined);
      if (e.discardOnExit || e.session.listenerCount === 0) p.discard(e);
    },
    onFault(e, err) {
      if (e.session.msgs.discardUnpublished()) logNotContinued(e.taskId, "write_failed");
      e.session.end("process_ended", `The connection to the ${e.session.driver.client === "codex" ? "Codex" : "Claude"} process broke (${String(err.message).slice(0, 120)}).`);
      p.kill(e);
    },
  };
}
