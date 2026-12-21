/*
 * The composer's measures (FR-01.86): send button 32 px (44 px on touch), air between the text and the bar,
 * smaller menu text, no leftovers of the microphone.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "styles", "chat.css"), "utf8");

describe("composer measures", () => {
  // @covers FR-01.86
  it("the send button is 32 px and 44 px on touch", () => {
    expect(css).toMatch(/\.chat-send, \.chat-stop \{[^}]*min-width: 32px; height: 32px;/);
    expect(css).toMatch(/@media \(max-width: 640px\), \(pointer: coarse\) \{[\s\S]*\.chat-send, \.chat-stop \{ min-width: 44px; height: 44px; \}/);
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
