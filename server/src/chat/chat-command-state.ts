/*
 * chat-command-state.ts — the command list of ONE chat session (FR-01.86, unit 3b, E-1, E-5).
 *
 * Holds what is offered and the names that clear the conversation. A list replaces the old one only
 * when it differs by value, and then `changed` tells the clients (one `commands` frame). A list that
 * Claude itself just gave (`learned`) is also reported to the folder memory (chat-command-memory.ts).
 */
import { randomUUID } from "node:crypto";

import { CLEAR_NAMES, type CommandSet } from "./chat-commands.js";
import type { ChatCommand } from "./chat-types.js";

/** How long after the write an `initialize` answer still counts (a late answer is ignored). */
export const INITIALIZE_WINDOW_MS = 30_000;

export class CommandState {
  commands: ChatCommand[] = [];
  clearNames: string[] = [...CLEAR_NAMES];
  /** The manager remembers a list Claude gave for the task's folder. */
  onLearned: ((set: CommandSet) => void) | undefined;
  /** Called once when an answer to our `initialize` request arrives (a start without a message waits for it, chat-remote-start.ts). */
  onAnswered: (() => void) | undefined;
  /** The folder's current remembered list: a session without a list of its own reports it on its next snapshot (E-6). */
  recall: (() => CommandSet | undefined) | undefined;
  /** True once Claude itself gave this session a valid list (an empty one included): the folder memory no longer overrides it. */
  private own = false;
  private readonly asked = new Map<string, number>();
  private raw: CommandSet | null = null;
  private terminal = new Set<string>();

  constructor(private readonly changed: (commands: ChatCommand[]) => void, private readonly now: () => number = Date.now) {}

  /** A new `initialize` request id; one child asks at a time, so an earlier open one is dropped. */
  ask(): string {
    const id = `init-${randomUUID()}`;
    this.asked.clear();
    this.asked.set(id, this.now());
    return id;
  }

  /** The write of the request failed: nothing is pending. */
  cancelAsked(): void { this.asked.clear(); }

  /** An answer: "ok" inside the window, "late" after it, "none" when the id is not ours. The id is spent either way. */
  take(requestId: string): "ok" | "late" | "none" {
    const at = this.asked.get(requestId);
    if (at === undefined) return "none";
    this.asked.delete(requestId);
    this.onAnswered?.();
    return this.now() - at <= INITIALIZE_WINDOW_MS ? "ok" : "late";
  }

  set(next: CommandSet, learned: boolean): void {
    if (learned) this.own = true;
    this.raw = next;
    this.clearNames = next.clearNames;
    this.apply();
    if (learned) this.publish();
  }

  /** The folder remembers the list as offered HERE (terminal-only names already dropped), so a sibling adopting it never offers them. */
  private publish(): void {
    if (this.raw) this.onLearned?.({ commands: this.commands, clearNames: this.raw.clearNames });
  }

  /** The start line's terminal-only names: dropped from what is offered, whichever of the two arrives first. */
  setTerminal(names: readonly string[]): void {
    this.terminal = new Set(names);
    if (this.apply() && this.own) this.publish(); // the start line came after the answer: correct what the folder remembers
  }

  private apply(): boolean {
    const next = (this.raw?.commands ?? []).filter((c) => !this.terminal.has(c.name.toLowerCase()));
    if (JSON.stringify(next) === JSON.stringify(this.commands)) return false;
    this.commands = next;
    this.changed(next);
    return true;
  }

  /** A session without a list of its own adopts the folder's current one (through `set`: a change goes out as a frame). */
  refresh(): void {
    const known = this.own ? undefined : this.recall?.();
    if (known) this.set(known, false);
  }

  /** The list for a snapshot; an absent list is an empty one. A pure read. */
  forSnapshot(): { commands?: ChatCommand[] } {
    return this.commands.length > 0 ? { commands: structuredClone(this.commands) } : {};
  }
}
