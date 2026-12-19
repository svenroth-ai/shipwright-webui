/*
 * chat-confirm.ts — which message of the user the CLI has started on (FR-01.86, unit 3b, E-10).
 *
 * Every message the app sent is confirmed exactly once, in the order it was sent. The CLI confirms a
 * message by echoing it back as a replayed user line; a command that answers without a model turn
 * (`/context`, `/usage`, ...) prints no such line, so the end of the turn confirms it instead. A line
 * that is not a replay (the summary of `/compact`, a tool result) and the echo of a local command's
 * own output never confirm anything: a message queued behind `/compact` stays queued until its turn.
 */

/** The echo of a local command's output, e.g. `<local-command-stdout>Compacted </local-command-stdout>`. */
export const isLocalCommandEcho = (text: string | null): boolean => text !== null && text.trimStart().startsWith("<local-command-");

export class ConfirmLedger {
  private readonly sent: string[] = [];
  private confirmedThisTurn = false;

  /** `unqueue` clears the "queued" flag of a message (and tells the clients). */
  constructor(private readonly unqueue: (id: string) => void) {}

  /** A message was accepted and written. */
  sentMessage(id: string): void {
    this.sent.push(id);
  }

  /** A line the CLI printed for a user message: `replay` is the parsed `isReplay`, `text` its text. */
  userLine(replay: boolean, text: string | null): void {
    if (!replay || isLocalCommandEcho(text)) return;
    this.confirmedThisTurn = true;
    this.confirmHead();
  }

  /** The turn ended: without a replayed line the turn's own message is confirmed now. */
  turnEnded(): void {
    if (!this.confirmedThisTurn) this.confirmHead();
    this.confirmedThisTurn = false;
  }

  /** The session ended or restarted: nothing is awaited any more. */
  clear(): void {
    this.sent.length = 0;
    this.confirmedThisTurn = false;
  }

  private confirmHead(): void {
    const id = this.sent.shift();
    if (id !== undefined) this.unqueue(id);
  }
}
