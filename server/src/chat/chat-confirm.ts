/*
 * chat-confirm.ts — which message of the user the CLI has started on (FR-01.86, unit 3b, E-10).
 *
 * Every message the app sent is confirmed exactly once. The CLI confirms a message by echoing it back as a
 * replayed user line (inside that message's own turn). The ledger matches the echo against the messages still
 * awaiting it: the plain text, or for a typed command the `<command-name>/x</command-name>` form against a
 * message whose first word is `/x`. Messages older than the matched one will never be replayed (the CLI dropped
 * them, e.g. an interrupt cleared its queue): they lose their "waiting" flag and nothing else. An echo that
 * matches nothing falls back to the oldest message, so an unexpected shape degrades instead of sticking.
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
const firstWord = (s: string): string => s.trim().split(/\s+/)[0] ?? "";

interface Sent { id: string; text: string; queued: boolean }

export class ConfirmLedger {
  private sent: Sent[] = [];
  private confirmedThisTurn = false;

  /** `unqueue` clears the "queued" flag of a message (and tells the clients). */
  constructor(private readonly unqueue: (id: string) => void) {}

  /** A message was accepted and written as `text`; `queued` = it was sent behind a running turn. */
  sentMessage(id: string, text: string, queued: boolean): void {
    this.sent.push({ id, text, queued });
  }

  /** A line the CLI printed for a user message: `replay` is the parsed `isReplay`, `text` its text. */
  userLine(replay: boolean, text: string | null): void {
    if (!replay || isLocalCommandEcho(text)) return;
    this.confirmedThisTurn = true;
    const cmd = text === null ? null : /<command-name>\s*(\/[^<\s]+)\s*<\/command-name>/.exec(text)?.[1] ?? null;
    const at = this.sent.findIndex((m) => (cmd !== null ? firstWord(m.text) === cmd : text !== null && norm(m.text) === norm(text)));
    this.confirmAt(at < 0 ? 0 : at);
  }

  /** The turn ended; `localCommand` is the name the result line gives for a local command. */
  turnEnded(localCommand: string | null = null): void {
    if (!this.confirmedThisTurn) {
      const named = localCommand === null ? -1 : this.sent.findIndex((m) => firstWord(m.text) === `/${localCommand}`);
      const head = this.sent[0];
      if (named >= 0) this.confirmAt(named);
      else if (head && (!head.queued || localCommand !== null)) this.confirmAt(0);
    }
    this.confirmedThisTurn = false;
  }

  /** The session ended or restarted: nothing is awaited any more. */
  clear(): void {
    this.sent = [];
    this.confirmedThisTurn = false;
  }

  /** Message `at` is confirmed; everything older was dropped by the CLI and only loses its flag. */
  private confirmAt(at: number): void {
    for (const m of this.sent.splice(0, at + 1)) this.unqueue(m.id);
  }
}
