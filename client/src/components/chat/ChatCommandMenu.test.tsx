/*
 * ChatCommandMenu — the highlighted entry scrolls the list and nothing else (FR-01.86, unit 3b, E-12).
 */
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatCommand } from "../../types/chatWire";
import { ChatCommandMenu } from "./ChatCommandMenu";

const cmds: ChatCommand[] = Array.from({ length: 10 }, (_, i) => ({ name: `c${i}`, description: "", argumentHint: "", kind: "skill" as const }));
const ROW = 40;
const VIEW = 120;

/** jsdom has no layout: the rows are 40 px high, in a list 120 px high. */
function stubLayout(): void {
  Object.defineProperty(HTMLElement.prototype, "offsetTop", { configurable: true, get() { const li = (this as HTMLElement).closest("li"); return li ? Array.from(li.parentElement!.children).indexOf(li) * ROW : 0; } });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get() { return (this as HTMLElement).tagName === "LI" ? ROW : 0; } });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get() { return (this as HTMLElement).tagName === "UL" ? VIEW : 0; } });
}

describe("long names", () => {
  // @covers FR-01.86
  it("the name element carries the full name as its title, so a name cut by an ellipsis stays readable", () => {
    const long = "demo-plugin:a-very-long-command-name-for-phones";
    const { getByTestId } = render(<ChatCommandMenu id="m" matches={[{ name: long, description: "d", argumentHint: "<h>", kind: "skill" }]} active={0} onPick={() => undefined} />);
    expect(getByTestId("chat-command-name")).toHaveAttribute("title", `/${long}`);
    expect(getByTestId("chat-command-name")).toHaveTextContent(`/${long}`);
  });
});

describe("the list follows the highlight", () => {
  // @covers FR-01.86
  it("changes only the list's own scrollTop and never calls scrollIntoView", () => {
    stubLayout();
    const into = vi.fn();
    HTMLElement.prototype.scrollIntoView = into;
    const { rerender, getByRole } = render(<ChatCommandMenu id="m" matches={cmds} active={0} onPick={() => undefined} />);
    const ul = getByRole("listbox");
    expect(ul.scrollTop).toBe(0);
    rerender(<ChatCommandMenu id="m" matches={cmds} active={5} onPick={() => undefined} />);
    expect(ul.scrollTop).toBe(6 * ROW - VIEW); // the row's bottom edge is the list's bottom edge
    rerender(<ChatCommandMenu id="m" matches={cmds} active={1} onPick={() => undefined} />);
    expect(ul.scrollTop).toBe(1 * ROW); // back up: the row's top edge
    rerender(<ChatCommandMenu id="m" matches={cmds} active={2} onPick={() => undefined} />);
    expect(ul.scrollTop).toBe(1 * ROW); // still visible: unchanged
    expect(into).not.toHaveBeenCalled();
  });
});
