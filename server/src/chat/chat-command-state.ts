/*
 * chat-command-state.ts — the command list of ONE chat session (FR-01.86, unit 3b, E-1, E-5).
 *
 * Holds what is offered and the names that clear the conversation. A list replaces the old one only
 * when it differs by value, and then `changed` tells the clients (one `commands` frame). A list that
 * Claude itself just gave (`learned`) is also reported to the folder memory (chat-command-memory.ts).
 */
import { CLEAR_NAMES, type CommandSet } from "./chat-commands.js";
import type { ChatCommand } from "./chat-types.js";

export class CommandState {
  commands: ChatCommand[] = [];
  clearNames: string[] = [...CLEAR_NAMES];
  /** The manager remembers a list Claude gave for the task's folder. */
  onLearned: ((set: CommandSet) => void) | undefined;

  constructor(private readonly changed: (commands: ChatCommand[]) => void) {}

  set(next: CommandSet, learned: boolean): void {
    this.clearNames = next.clearNames;
    if (JSON.stringify(next.commands) !== JSON.stringify(this.commands)) {
      this.commands = next.commands;
      this.changed(this.commands);
    }
    if (learned) this.onLearned?.(next);
  }

  /** The list for a snapshot; an absent list is an empty one. */
  forSnapshot(): { commands?: ChatCommand[] } {
    return this.commands.length > 0 ? { commands: structuredClone(this.commands) } : {};
  }
}
