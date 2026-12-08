/*
 * The honesty line (A19, FR-01.63, AC4). A terminal-answered entry states
 * plainly that the operator answers in the terminal and the WebUI does NOT
 * answer for them — so nobody is left guessing whether a click "sent" their
 * reply. The copy is a REQUIREMENT (asserted in a test), not decoration; kept as
 * one canonical string. It sits in the entry's details as a boxed note. A leaf
 * module so the details and InboxCard can both import it without a cycle.
 */
import { Info } from "lucide-react";

export const INBOX_TERMINAL_HONESTY =
  "Claude is waiting for your answer. Type it in the task's terminal — the WebUI doesn't answer for you.";

export function InboxTerminalHonesty({ itemKey }: { itemKey: string }) {
  return (
    <p data-testid={`inbox-honesty-${itemKey}`} className="detail-note">
      <Info size={16} aria-hidden="true" />
      <span>{INBOX_TERMINAL_HONESTY}</span>
    </p>
  );
}
