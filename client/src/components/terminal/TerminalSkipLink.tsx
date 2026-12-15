/*
 * Skip link in front of the embedded terminal (WCAG 2.1.2 / 2.4.1, FR-01.38). The terminal takes
 * Tab for the shell, so a keyboard user needs a way past it: this control moves focus to the next
 * control after the terminal, and its text names the key that leaves the terminal from inside it.
 * Hidden until focused, so the terminal looks the same for a pointer user.
 */
import { focusAfterTerminal, TERMINAL_EXIT_KEY_LABEL } from "./terminal-exit-key";

export function TerminalSkipLink({ getRoot }: { getRoot: () => Element | null }) {
  return (
    <button
      type="button"
      data-testid="terminal-skip-link"
      className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:left-2 focus-visible:top-2 focus-visible:z-10 focus-visible:rounded-md focus-visible:bg-[#f5f5f4] focus-visible:px-3 focus-visible:py-1.5 focus-visible:text-[13px] focus-visible:font-medium focus-visible:text-[#1c1917] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5ED6C1]"
      onClick={() => focusAfterTerminal(getRoot())}
    >
      Skip terminal (inside it, press {TERMINAL_EXIT_KEY_LABEL} to leave)
    </button>
  );
}
