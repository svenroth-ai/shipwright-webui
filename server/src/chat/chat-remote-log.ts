/*
 * chat-remote-log.ts — one server log line per change of a chat's Remote Control state (FR-01.86).
 *
 * The logged state is the one `ChatRemote.view()` reports. The store (chat-remote.ts) calls `sync` after anything that may
 * have changed it, with that state for every task it has a record of and the state of a task without one (`waiting` while
 * the setting is on, else `off`); this module compares with what it saw last, so no path can be missed. A task whose record
 * appears or goes is compared with that absent state. When the setting itself flips, tasks without a record move with it
 * and get NO line. Only tasks with a record are remembered.
 * A line holds the time, the task and the two states, never `detail`, an address, an epoch, a request id or CLI text.
 */
import type { RemoteState } from "./chat-remote-types.js";

export type LogWriter = (line: string) => void;

export class RemoteStateLog {
  /** The state seen last, per task with a record. */
  private readonly last = new Map<string, RemoteState>();
  /** The state a task without a record stood at at the last `sync`. */
  private absent: RemoteState = "off";

  constructor(private readonly now: () => number, private readonly write: LogWriter = (line) => console.log(line)) {}

  sync(states: ReadonlyMap<string, RemoteState>, absent: RemoteState): void {
    for (const id of new Set([...this.last.keys(), ...states.keys()])) {
      const from = this.last.get(id) ?? this.absent;
      const state = states.get(id);
      const to = state ?? absent;
      if (state === undefined) this.last.delete(id);
      else this.last.set(id, state);
      if (from !== to) this.write(JSON.stringify({ level: "info", message: "chat remote control state", at: new Date(this.now()).toISOString(), taskId: id, from, to }));
    }
    this.absent = absent;
  }
}
