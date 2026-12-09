/*
 * Rules added after the third visual review of the shared elements (FR-01.38):
 * every one is keyed on touch or the compact width, so a mouse keeps what it has.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dir = path.dirname(fileURLToPath(import.meta.url));
const css = (f: string) => fs.readFileSync(path.join(dir, f), "utf8");

describe("shared elements, round 3", () => {
  // @covers FR-01.38
  it("gives the task detail the same white 22px back arrow as every page, on touch only", () => {
    const c = css("touch-chrome.css");
    expect(c).toMatch(/html\[data-input="touch"\] \[data-testid="task-detail-back"\] svg \{ width: 22px; height: 22px; \}/);
    expect(c).toMatch(/\[data-testid="task-detail-back"\] \{[^}]*color: #fff/);
  });

  // @covers FR-01.38
  it("hides only the title while the phone search is open", () => {
    const c = css("shell.css");
    expect(c).toMatch(/\.page-head\[data-search="open"\] \.page-head-lead \{ display: none; \}/);
    expect(c).not.toMatch(/\[data-search="open"\] \.page-head-end > :not/);
  });

  // @covers FR-01.38
  it("draws the dialog close ring only for the keyboard", () => {
    const c = css("sheet.css");
    expect(c).toContain('html[data-input="touch"]:not([data-modality="keyboard"]) [role="dialog"]');
  });

  // @covers FR-01.38
  it("makes the tablet create rows 44px and the phase chip a blue pill with the layers icon", () => {
    const c = css("touch-elements.css");
    expect(c).toMatch(/\[data-testid="create-menu-dropdown"\] \[role="menuitem"\] \{ min-height: 44px;/);
    expect(c).toMatch(/\.sw-phase-chip \.sw-phase-ic \{ display: inline-block/);
    expect(c).toMatch(/\.sw-phase-chip \.sw-phase-dot \{ display: none; \}/);
  });

  // @covers FR-01.38
  it("puts the touch white-on-white texts on pinned dark tokens", () => {
    const c = css("touch-chrome.css");
    expect(c).toMatch(/triage-empty-state[^{]*\{[^}]*background: #fff/);
    expect(c).toMatch(/html\[data-width="compact"\] \.fp-chip \{[^}]*--ink: #1c1917/);
  });
});
