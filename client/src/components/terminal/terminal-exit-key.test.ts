/** @covers FR-01.38 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusAfterTerminal, isTerminalExitChord, leftTerminalRecently, nextTabbableAfter, TERMINAL_EXIT_KEY_LABEL, withTerminalExit } from "./terminal-exit-key";

const key = (over: Partial<KeyboardEvent> = {}) =>
  ({ code: "Period", ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, type: "keydown", repeat: false, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...over }) as unknown as KeyboardEvent;

afterEach(() => {
  document.body.innerHTML = "";
});

describe("isTerminalExitChord", () => {
  // @covers FR-01.38
  it("is Ctrl+Shift+Period and nothing near it", () => {
    expect(TERMINAL_EXIT_KEY_LABEL).toBe("Ctrl+Shift+.");
    expect(isTerminalExitChord(key())).toBe(true);
    expect(isTerminalExitChord(key({ shiftKey: false }))).toBe(false); // Ctrl+. alone
    expect(isTerminalExitChord(key({ ctrlKey: false }))).toBe(false);
    expect(isTerminalExitChord(key({ altKey: true }))).toBe(false); // Ctrl+Alt is AltGr on Swiss/German layouts
    expect(isTerminalExitChord(key({ metaKey: true }))).toBe(false);
    expect(isTerminalExitChord(key({ code: "Comma" }))).toBe(false);
    expect(isTerminalExitChord(key({ key: "v" }))).toBe(false); // Dvorak: Ctrl+Shift+V (plain paste) sits on that key
    expect(isTerminalExitChord(key({ key: ">" }))).toBe(true);
  });
});

describe("withTerminalExit", () => {
  // @covers FR-01.38
  it("leaves the terminal on the chord and never forwards it", () => {
    const inner = vi.fn(() => true);
    const exit = vi.fn();
    const ev = key();
    expect(withTerminalExit(inner, exit)(ev)).toBe(false);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(inner).not.toHaveBeenCalled();
    expect(ev.preventDefault).toHaveBeenCalled();
  });

  // @covers FR-01.38
  it("leaves a held chord, a keyup and every other key alone", () => {
    const inner = vi.fn(() => true);
    const exit = vi.fn();
    const handler = withTerminalExit(inner, exit);
    expect(handler(key({ repeat: true }))).toBe(false);
    expect(handler(key({ type: "keyup" }))).toBe(false);
    expect(exit).not.toHaveBeenCalled();
    expect(handler(key({ code: "Tab", ctrlKey: false, shiftKey: false }))).toBe(true);
    expect(inner).toHaveBeenCalledTimes(1);
  });
});

describe("focusAfterTerminal", () => {
  const dom = (extra = "") => {
    document.body.innerHTML = `<button id="before">b</button><div id="term"><button id="skip">s</button><textarea id="x"></textarea></div><button id="hidden" tabindex="-1">h</button><button id="off" disabled>o</button><div hidden><button id="gone">g</button></div><a id="next" href="#">n</a>${extra}`;
    return document.getElementById("term")!;
  };

  // @covers FR-01.38
  it("finds the first control after the terminal that Tab would reach", () => {
    const term = dom();
    expect(nextTabbableAfter(term)?.id).toBe("next");
    focusAfterTerminal(term);
    expect(document.activeElement?.id).toBe("next");
  });

  // @covers FR-01.38
  it("ignores controls before and inside the terminal", () => {
    const term = dom();
    expect(nextTabbableAfter(term)?.id).not.toBe("before");
    expect(nextTabbableAfter(term)?.id).not.toBe("skip");
  });

  // @covers FR-01.38
  it("releases focus when nothing follows the terminal", () => {
    document.body.innerHTML = `<div id="term"><textarea id="x"></textarea></div>`;
    const x = document.getElementById("x")!;
    x.focus();
    focusAfterTerminal(document.getElementById("term"));
    expect(document.activeElement).not.toBe(x);
  });

  // @covers FR-01.38
  it("does nothing without a terminal", () => {
    expect(() => focusAfterTerminal(null)).not.toThrow();
  });
});

describe("leftTerminalRecently", () => {
  // @covers FR-01.38
  it("is true for a few seconds after focus left that terminal, and only for that terminal", () => {
    const a = document.createElement("div");
    const b = document.createElement("div");
    document.body.append(a, b);
    expect(leftTerminalRecently(a)).toBe(false);
    focusAfterTerminal(a);
    expect(leftTerminalRecently(a)).toBe(true);
    expect(leftTerminalRecently(b)).toBe(false);
    expect(leftTerminalRecently(a, Date.now() + 6000)).toBe(false);
    expect(leftTerminalRecently(null)).toBe(false);
  });
});
