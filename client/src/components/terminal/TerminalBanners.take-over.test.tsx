/*
 * TerminalBanners.take-over.test.tsx — the "Take over here" button on the read-only
 * notice (FR-01.28).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { TerminalBanners, type TerminalBannersProps } from "./TerminalBanners";

afterEach(cleanup);

function props(over: Partial<TerminalBannersProps> = {}): TerminalBannersProps {
  return {
    reconnecting: false,
    reconnectStalled: false,
    readOnly: true,
    showResetBanner: false,
    resetScrollbackBytes: null,
    onDismissResetBanner: vi.fn(),
    replayOnly: false,
    previewCommand: null,
    manualSendCommand: null,
    onManualSend: vi.fn(),
    onDismissManualSend: vi.fn(),
    clipboardNotice: null,
    onDismissClipboardNotice: vi.fn(),
    ...over,
  };
}

describe("TerminalBanners — take over", () => {
  // @covers FR-01.28
  it("AC-1: the read-only notice carries a Take over here button that calls the control", () => {
    const run = vi.fn();
    render(<TerminalBanners {...props({ takeOver: { run, busy: false } })} />);
    const btn = screen.getByTestId("terminal-take-over");
    expect(btn.textContent).toBe("Take over here");
    expect(screen.getByTestId("embedded-terminal-readonly").contains(btn)).toBe(true);
    fireEvent.click(btn);
    expect(run).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.28
  it("the button is disabled while a request is in flight (double tap guard)", () => {
    const run = vi.fn();
    render(<TerminalBanners {...props({ takeOver: { run, busy: true } })} />);
    const btn = screen.getByTestId("terminal-take-over") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(run).not.toHaveBeenCalled();
  });

  // @covers FR-01.28
  it("there is no button for a writer (no notice) or without a take over control", () => {
    const run = vi.fn();
    const { rerender } = render(<TerminalBanners {...props({ readOnly: false, takeOver: { run, busy: false } })} />);
    expect(screen.queryByTestId("terminal-take-over")).toBeNull();
    rerender(<TerminalBanners {...props()} />);
    expect(screen.queryByTestId("terminal-take-over")).toBeNull();
    expect(screen.getByTestId("embedded-terminal-readonly")).toBeTruthy();
  });

  // @covers FR-01.28
  it("E-8/E-9: class fence: 44 px on touch, banner tokens only, no animation classes", () => {
    render(<TerminalBanners {...props({ takeOver: { run: vi.fn(), busy: false } })} />);
    const cls = screen.getByTestId("terminal-take-over").className;
    expect(cls).toMatch(/pointer-coarse:min-h-11/);
    // a narrow window without a touch pointer (and the phone-width visual capture) gets the same height
    expect(cls).toMatch(/max-md:min-h-11/);
    expect(cls).toMatch(/var\(--color-warning/);
    expect(cls).not.toMatch(/animate-|transition|opacity-0/);
  });
});
