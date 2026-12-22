/*
 * chat-remote-types.ts — the types of the Remote Control store (chat-remote.ts), split out of that file.
 */
export type RemoteState = "off" | "waiting" | "connecting" | "connected" | "failed";

/** What the info panel's row reads. `detail` is the CLI's own reason after a failure. */
export interface RemoteView { state: RemoteState; detail?: string; canSwitch: boolean;
  /** `failed`, yet the session may still be reachable: a refused switch-off, or a request that timed out and may still connect. */
  mayBeLive: boolean;
  /** What the switch shows: true for waiting, connecting, connected and a failure that may still be on (R-4). */
  on: boolean;
  /** A request is unconfirmed: the switch shows its target position and is busy. */
  pending: boolean;
  /** This chat's switch was moved by hand since the setting was last saved. */
  own: boolean }

export interface RemoteRec {
  /** true / false: the user chose; null: follow the setting. */
  wish: boolean | null;
  state: RemoteState;
  detail?: string;
  /** The latest request we wrote: only its answer counts (a superseded one is ignored). */
  requestId: string | null;
  /** The bridge epoch of the accepted answer; a later line of another epoch is foreign. */
  epoch: number | null;
  /** The current on-request has been answered (a `connected` line only counts after that). */
  answered: boolean;
  /** A `connected` line that arrived before the answer: its epoch (or null), applied or dropped when the answer comes. */
  held: { epoch: number | null } | null;
  /** The direction of the current request. */
  dir: "on" | "off";
  /** The effective wish of THIS process, frozen at the spawn and changed only by an explicit switch (E-7). */
  eff: boolean;
  /** The current on-request ran out of time; a late answer and a late `connected` of the same request are still accepted. */
  timedOut: boolean;
  /** The current switch-off was written and has not been answered. */
  offPending: boolean;
  /** A switch-off was refused, did not get an answer in time, or could not be written. */
  offRefused: boolean;
  /** When the current wait for `connected` began. */
  since: number;
  /** Writes one stdin line to the task's process; null while there is none. */
  write: ((line: string) => void) | null;
}
