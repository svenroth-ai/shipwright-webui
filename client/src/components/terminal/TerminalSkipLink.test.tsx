/** @covers FR-01.38 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TerminalSkipLink } from "./TerminalSkipLink";
import { TERMINAL_EXIT_KEY_LABEL } from "./terminal-exit-key";

describe("TerminalSkipLink", () => {
  // @covers FR-01.38
  it("names the exit key and moves focus to the next control after the terminal", () => {
    document.body.innerHTML = `<div id="root"></div><button id="after">after</button>`;
    const root = document.getElementById("root") as HTMLElement;
    render(<TerminalSkipLink getRoot={() => root} />, { container: root });
    const link = screen.getByTestId("terminal-skip-link");
    expect(link.textContent).toContain(TERMINAL_EXIT_KEY_LABEL);
    fireEvent.click(link);
    expect(document.activeElement?.id).toBe("after");
  });
});
