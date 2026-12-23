/*
 * chat-remote-log.ts — one server log line per change of a chat's Remote Control state (FR-01.86).
 *
 * The store (chat-remote.ts) calls `sync` with its records after anything that may have changed them; this module compares
 * with what it logged last, so no path can be missed. A record that appears comes from `off`, a removed one goes to `off`.
 * A line holds the time, the task and the two states, never `detail`, an address, an epoch, a request id or CLI text.
 */
import type { RemoteState } from "./chat-remote-types.js";

export type LogWriter = (line: string) => void;

export class RemoteStateLog {
  /** The state last logged per task; a task not listed stands at `off`. */
  private readonly last = new Map<string, RemoteState>();

  constructor(private readonly now: () => number, private readonly write: LogWriter = (line) => console.log(line)) {}

  sync(recs: ReadonlyMap<string, { state: RemoteState }>): void {
    for (const id of new Set([...this.last.keys(), ...recs.keys()])) {
      const from = this.last.get(id) ?? "off";
      const to = recs.get(id)?.state ?? "off";
      if (to === "off") this.last.delete(id);
      else this.last.set(id, to);
      if (from !== to) this.write(JSON.stringify({ level: "info", message: "chat remote control state", at: new Date(this.now()).toISOString(), taskId: id, from, to }));
    }
  }
}
