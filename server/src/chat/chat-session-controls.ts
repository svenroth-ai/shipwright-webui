/*
 * chat-session-controls.ts — the control requests of ONE chat that still await the CLI's answer (FR-01.86):
 * interrupt, set_model, set_permission_mode. Split out of chat-session.ts; pure, returns the stdin lines.
 */
import { randomUUID } from "node:crypto";

import type { ChatDriver } from "./chat-driver.js";
import type { ChatMode } from "./chat-types.js";

export type ControlKind = "model" | "mode" | "interrupt";

export class ChatControls {
  /** Request id -> what it changes. */
  private readonly pending = new Map<string, ControlKind>();
  /** The user stopped the running turn: set when the interrupt is written, dropped at the result or the next start line. */
  stopped = false;

  constructor(private readonly driver: ChatDriver) {}

  /** The CLI's answer to a control request of ours; undefined when it was not one we track (the echo of a response). */
  take(requestId: string): ControlKind | undefined {
    const kind = this.pending.get(requestId);
    this.pending.delete(requestId);
    return kind;
  }

  /** An interrupt of ours the CLI has not answered yet. */
  get interruptOutstanding(): boolean { return Array.from(this.pending.values()).includes("interrupt"); }

  clearInterrupts(): void {
    this.stopped = false;
    for (const [id, k] of this.pending) if (k === "interrupt") this.pending.delete(id);
  }

  clear(): void { this.pending.clear(); this.stopped = false; }

  interrupt(): string {
    const id = `int-${randomUUID()}`;
    this.pending.set(id, "interrupt");
    this.stopped = true;
    return this.driver.interrupt(id);
  }

  /** null: no line goes out, so no answer is awaited. */
  mode(mode: ChatMode): string | null {
    return this.awaiting("mode", (id) => this.driver.setMode(id, mode));
  }

  model(model: string): string | null {
    return this.awaiting("model", (id) => this.driver.setModel(id, model));
  }

  private awaiting(kind: ControlKind, build: (id: string) => string | null): string | null {
    const id = `${kind}-${randomUUID()}`;
    const line = build(id);
    if (line !== null) this.pending.set(id, kind);
    return line;
  }
}
