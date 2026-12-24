/*
 * chat-confirm.ts — which message of the user the CLI has started on (FR-01.86, unit 3b, E-10).
 *
 * Every message the app sent is confirmed exactly once. The CLI confirms a message by echoing it back as a
 * replayed user line (inside that message's own turn). The ledger matches the echo against the messages still
 * awaiting it: the plain text, or for a typed command the `<command-name>/x</command-name>` form against a
 * message whose first word is `/x`. Messages older than the matched one will never be replayed (the CLI dropped
 * them): they lose their "waiting" flag and nothing else. (A plain interrupt does NOT drop a queued message: the
 * CLI runs it next and replays it in its own turn, so it keeps waiting until then.) An echo that matches nothing
 * confirms the oldest message only when nothing was confirmed in this turn yet, so an unexpected shape degrades
 * instead of sticking, and a second odd echo inside a turn changes nothing.
 *
 * A CLI that names our uuids drops nothing silently: from then on a confirmation takes ONLY the message it names,
 * and an older one keeps waiting for its own `started`, its `cancelled` or the end of the process. The rule by
 * position above is the fallback for the time before that.
 *
 * A command that answers without a model turn (`/context`, `/usage`, ...) prints no replay, so the end of its
 * turn confirms it instead, but only when the turn is known to be that message's: it was sent while the chat was
 * idle, or the result line names a local command. A result that follows no replay of a queued message (a turn
 * the CLI began on its own) confirms nothing. A line that is not a replay (the summary of `/compact`, a tool
 * result) and the echo of a local command's own output never confirm anything.
 */

/** The echo of a local command's output, e.g. `<local-command-stdout>Compacted </local-command-stdout>`. */
export const isLocalCommandEcho = (text: string | null): boolean => text !== null && text.trimStart().startsWith("<local-command-");

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();
const firstWord = (s: string): string => (s.trim().split(/\s+/)[0] ?? "").toLowerCase();

interface Sent { id: string; text: string; queued: boolean; uuid?: string }

export class ConfirmLedger {
  private sent: Sent[] = [];
  private confirmedThisTurn = false;
  private exact = false;

  /** `unqueue` clears the "queued" flag of a message (and tells the clients). */
  constructor(private readonly unqueue: (id: string) => void) {}

  /** A message was accepted and written as `text`; `queued` = it was sent behind a running turn. */
  sentMessage(id: string, text: string, queued: boolean, uuid?: string): void {
    this.sent.push({ id, text, queued, ...(uuid ? { uuid } : {}) });
  }

  /** The CLI has named one of our uuids. */
  honour(): void {
    this.exact = true;
  }

  /**
   * The CLI names OUR uuid: it has the message (a replay, or a `started` line with `onlyQueued`, which leaves a
   * message sent while idle to its own replay or turn end). Authoritative, before any text match.
   */
  started(uuid: string, onlyQueued: boolean): void {
    const at = this.sent.findIndex((m) => m.uuid === uuid);
    if (onlyQueued && !this.sent[at]?.queued) return;
    if (at < 0) return;
    this.confirmedThisTurn = true;
    this.confirmAt(at);
  }

  /** The message was taken back: nothing is awaited for it. */
  forget(id: string): void {
    this.sent = this.sent.filter((m) => m.id !== id);
  }

  /** A message was sent and the CLI has not confirmed it yet (R-19b): its turn is about to start although the status may still say idle. */
  get awaiting(): boolean {
    return this.sent.length > 0;
  }

  /** This message was written and the CLI has not confirmed it. */
  awaits(id: string): boolean {
    return this.sent.some((m) => m.id === id);
  }

  /** A line the CLI printed for a user message: `replay` is the parsed `isReplay`, `text` its text. */
  userLine(replay: boolean, text: string | null): void {
    if (!replay || isLocalCommandEcho(text)) return;
    const first = !this.confirmedThisTurn;
    this.confirmedThisTurn = true;
    const cmd = (text === null ? null : /<command-name>\s*(\/[^<\s]+)\s*<\/command-name>/.exec(text)?.[1] ?? null)?.toLowerCase() ?? null;
    const at = this.sent.findIndex((m) => (cmd !== null ? firstWord(m.text) === cmd : text !== null && norm(m.text) === norm(text)));
    if (at >= 0) this.confirmAt(at);
    else if (first) this.confirmAt(0);
  }

  /** The turn ended; `localCommand` is the name the result line gives for a local command. */
  turnEnded(localCommand: string | null = null): void {
    if (!this.confirmedThisTurn) {
      const named = localCommand === null ? -1 : this.sent.findIndex((m) => firstWord(m.text) === `/${localCommand.toLowerCase()}`);
      const head = this.sent[0];
      if (named >= 0) this.confirmAt(named);
      else if (head && (!head.queued || localCommand !== null)) this.confirmAt(0);
    }
    this.confirmedThisTurn = false;
  }

  /** A turn of another device is over: it confirms nothing by position, and what it started counts for that turn only. */
  remoteTurnEnded(): void {
    this.confirmedThisTurn = false;
  }

  /** The session ended or restarted: nothing is awaited any more. */
  clear(): void {
    this.sent = [];
    this.confirmedThisTurn = false;
    this.exact = false;
  }

  /** Message `at` is confirmed; before the CLI named a uuid of ours, everything older counts as dropped by it and only loses its flag. */
  private confirmAt(at: number): void {
    const done = this.exact ? this.sent.splice(at, 1) : this.sent.splice(0, at + 1);
    for (const m of done) this.unqueue(m.id);
  }
}
