/*
 * The composer's measures (FR-01.86): send button 28 px painted (44 px hit area on touch), air between the text and the bar,
 * smaller menu text, no leftovers of the microphone.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "styles", "chat.css"), "utf8");

describe("composer measures", () => {
  // @covers FR-01.86
  it("the send button is 28 px, with a 44 px hit area on touch", () => {
    expect(css).toMatch(/\.chat-send, \.chat-stop \{[^}]*min-width: 28px; height: 28px;/);
    expect(css).toMatch(/\.chat-send::after[^}]*height: 44px;/);
  });

  // @covers FR-01.86
  it("Stop with its square is 28 px wide like send; only the text form is wider", () => {
    expect(css).toMatch(/\.chat-stop \{[^}]*width: 28px; padding: 0; \}/);
    expect(css).toMatch(/\.chat-stop:has\(\.chat-stop-text\) \{ width: auto; padding: 0 8px; \}/);
  });

  // @covers FR-01.86
  it("send and stop end the bottom row of the message box, under a field of full width", () => {
    expect(css).toMatch(/\.chat-actions-end \{[^}]*margin-left: auto;[^}]*flex-shrink: 0;/);
    expect(css).not.toMatch(/\.chat-field\b/);
    expect(css).toMatch(/\.chat-chip \{[^}]*min-width: 0;/);
    expect(css).toMatch(/\.chat-chip > span \{[^}]*text-overflow: ellipsis;/);
  });

  // @covers FR-01.86
  it("the box has more air around the text than before, and menu items are 12 px", () => {
    expect(css).toMatch(/\.chat-box \{ display: grid; gap: 8px; padding: 10px 10px 8px 14px;/);
    expect(css).toMatch(/\.chat-menu-item \{[^}]*font-size: 12px;/);
  });

  // @covers FR-01.86
  it("nothing of the microphone is left in the styles or the components", () => {
    expect(css).not.toMatch(/data-listening|chat-icon-btn\[data-active\]/);
    expect(existsSync(resolve(dirname(fileURLToPath(import.meta.url)), "useChatSpeech.ts"))).toBe(false);
    const composer = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "ChatComposer.tsx"), "utf8");
    expect(composer).not.toMatch(/speech|Mic\b|chat-mic/i);
  });
});

describe("round 3: menus keep off the viewport edge, the Remote Control row is centred", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  // @covers FR-01.86
  it("both composer menus keep 8 px from the viewport edges", () => {
    const chips = ["ChatChips.tsx", "ChatModelMenu.tsx"].map((name) => readFileSync(resolve(here, name), "utf8")).join("\n");
    expect(chips.match(/collisionPadding=\{8\}/g)).toHaveLength(2);
  });

  // @covers FR-01.86
  it("a row with a switch centres switch and label on one line", () => {
    const side = readFileSync(resolve(here, "..", "..", "styles", "mission-sidebar.css"), "utf8");
    expect(side).toMatch(/\.env-row:has\(\.sw-switch\) \{ align-items: center; \}/);
    expect(side).toMatch(/\.env-v:has\(> \.sw-switch\) \{ display: flex; align-items: center;/);
  });
});

describe("the live block above the message field (O-7, O-8)", () => {
  // @covers FR-01.86
  it("the status line is 12 px like the commands and the time follows the step; the block has one border and one font size", () => {
    expect(css).toMatch(/\.chat-working \{[^}]*font-size: 12px;/);
    expect(css).toMatch(/\.chat-status-main \{[^}]*flex: 0 1 auto;/);
    expect(css).toMatch(/\.chat-status-time \{[^}]*flex-shrink: 0;/);
    const live = /\.chat-live \{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(live).toMatch(/font-size: 12px;/);
    expect(live.match(/border-top: 1px solid/g)).toHaveLength(1);
    expect(/\.chat-running \{[^}]*\}/.exec(css)?.[0] ?? "").not.toMatch(/border/);
    expect(css).toMatch(/\.chat-live\[data-empty\] \{ padding: 0; border-top: 0; \}/);
  });
});
