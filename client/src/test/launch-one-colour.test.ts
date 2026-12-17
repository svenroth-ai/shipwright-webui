/**
 * design-check A6 — Launch, Resume and Retry are ONE colour, the primary teal
 * (`--btn-primary-bg`, hover `--btn-primary-bg-hover`). Green stays for status only.
 * This replaces the old rule "Launch green, Resume teal".
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");

// @covers FR-01.38
describe("Launch / Resume / Retry share the primary teal", () => {
  for (const file of [
    "components/external/TerminalLaunchButton.tsx",
    "components/external/TaskDetailHeader/LaunchCTA.tsx",
    "components/external/TaskDetailHeader/ResumeCTA.tsx",
  ]) {
    it(`${file} paints the primary token and no status green`, () => {
      const src = read(file).split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
      expect(src).toContain("--btn-primary-bg");
      expect(src).not.toMatch(/--color-success|var\(--ok\)|--color-resume|#047857/);
    });
  }

  it("the lane strip and lane body primary buttons use the primary token, hover included", () => {
    const css = read("styles/board-strips.css");
    for (const cls of [".lane-strip-btn--primary", ".lane-body-btn--primary"]) {
      const rules = css.split("\n").filter((l) => l.startsWith(cls));
      expect(rules.length).toBeGreaterThan(0);
      for (const rule of rules) expect(rule).not.toMatch(/var\(--ok\)/);
      expect(rules.join("\n")).toContain("var(--btn-primary-bg)");
      expect(rules.join("\n")).toContain("var(--btn-primary-bg-hover)");
    }
  });
});
