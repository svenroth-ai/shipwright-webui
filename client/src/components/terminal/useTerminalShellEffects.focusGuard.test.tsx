/** @covers FR-01.38 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { RefObject } from "react";
import type { Terminal } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";

import { menuLayer } from "../../lib/menuLayer";
import { focusAfterTerminal } from "./terminal-exit-key";
import { useTerminalShellEffects } from "./useTerminalShellEffects";
import type { UseTerminalSocketResult } from "../../hooks/useTerminalSocket";

// The first-connect focus must still happen for a normal tab activation, and must not run
// while a non-modal menu is open or right after the user skipped / left this terminal.

function setup() {
  const root = document.createElement("div");
  root.setAttribute("data-testid", "embedded-terminal");
  const element = document.createElement("div");
  root.appendChild(element);
  document.body.appendChild(root);
  const focus = vi.fn();
  const term = { element, focus, refresh: vi.fn(), rows: 24, cols: 80 } as unknown as Terminal;
  const ref = <T,>(current: T): RefObject<T> => ({ current });
  const render = () =>
    renderHook(() =>
      useTerminalShellEffects({
        socket: { ready: true, role: "writer", reconnecting: false } as unknown as UseTerminalSocketResult,
        active: true,
        termRef: ref<Terminal | null>(term),
        fitAddonRef: ref<FitAddon | null>(null),
        disposedRef: ref(false),
        setReadOnlyArmed: vi.fn(),
        setReconnectingArmed: vi.fn(),
      }),
    );
  const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  return { root, focus, render, flush };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("terminal first-connect focus guard", () => {
  // @covers FR-01.38
  it("focuses the terminal on a normal activation", async () => {
    const t = setup();
    t.render();
    await t.flush();
    expect(t.focus).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.38
  it("does not take focus while a dropdown menu is open", async () => {
    const t = setup();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    menuLayer()!.appendChild(menu);
    t.render();
    await t.flush();
    expect(t.focus).not.toHaveBeenCalled();
  });

  // @covers FR-01.38
  it("does not take focus back right after the user left this terminal", async () => {
    const t = setup();
    focusAfterTerminal(t.root);
    t.render();
    await t.flush();
    expect(t.focus).not.toHaveBeenCalled();
  });

  // @covers FR-01.38
  it("is not affected by the user leaving a different terminal", async () => {
    const t = setup();
    const other = document.createElement("div");
    document.body.appendChild(other);
    focusAfterTerminal(other);
    t.render();
    await t.flush();
    expect(t.focus).toHaveBeenCalledTimes(1);
  });
});
