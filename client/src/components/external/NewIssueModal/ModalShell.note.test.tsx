/*
 * The box that explains "Save to Backlog" / "Launch" is neutral in every New dialog (design check C2):
 * grey fill and grey left edge, the same for every mode. The mode colour stays on the icon beside the title.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";

import { ModalShell } from "./ModalShell";
import { PALETTE } from "./palette";
import type { Mode } from "./types";
import type { ActionDefinition } from "../../../lib/externalApi";

afterEach(cleanup);

const ACTION: ActionDefinition = { id: "new-task", label: "New task", kind: "external_launch", command_template: "claude /x" };
const MODES = Object.keys(PALETTE) as Mode[];

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe.each(MODES)("New dialog note box, mode %s", (mode) => {
  // @covers FR-01.38
  it("is the neutral note, not the mode palette", () => {
    render(
      <ModalShell open onOpenChange={() => {}} mode={mode} action={ACTION} palette={PALETTE[mode]} canSubmit submitting={false} error={null} onSubmit={() => {}}>
        <div>body</div>
      </ModalShell>,
    );
    const note = screen.getByTestId("new-issue-note");
    expect(note.className).toContain("new-issue-note");
    expect(note.getAttribute("style") ?? "").not.toMatch(/background|border-left|color/);
    expect(note.textContent).toContain("Save to Backlog:");
    expect(note.textContent).toContain("Launch:");
  });
});

describe("neutral note colours", () => {
  const css = readFileSync(path.resolve(__dirname, "../../../styles/sheet.css"), "utf8");
  const rule = /\.new-issue-note\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  // @covers FR-01.38
  it("a grey fill, a grey left edge and dark text with at least 4.5:1", () => {
    expect(rule).toContain("background: var(--g100)");
    expect(rule).toMatch(/border-left: 3px solid var\(--g500\)/);
    const deck = readFileSync(path.resolve(__dirname, "../../../styles/weather-deck.css"), "utf8");
    const token = (name: string) => new RegExp(name + ":\\s*(#[0-9A-Fa-f]{6})").exec(deck)?.[1] ?? "";
    expect(contrast(token("--g800"), token("--g100"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token("--g800"), token("--surface-form"))).toBeGreaterThanOrEqual(4.5);
    expect(rule).toContain("color: var(--g800)");
  });
  // @covers FR-01.38
  it("stays visible on the beige body: a hairline frames the fill", () => {
    expect(rule).toMatch(/border: 1px solid var\(--g300\)/);
  });
});
