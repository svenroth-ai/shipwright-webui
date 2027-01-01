/**
 * The touch tablet browser project is part of the merge gate
 * (iterate-2026-12-23-ci-tablet-touch-e2e).
 *
 * Until this run the tablet project ran on a developer machine only, and the CI
 * stack could not run a chat spec at all (no stand-in for Claude Code). The
 * tablet step sits inside the job whose check name is already required, so a
 * red tablet test blocks a merge. Text assertions only, as in
 * ci-action-pinning-posture.test.ts.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../");
const read = (...p: string[]): string => fs.readFileSync(path.join(repoRoot, ...p), "utf8");

/** The text of one job of ci.yml: from its key to the next key at job level. */
function jobText(yml: string, job: string): string {
  const lines = yml.split(/\r?\n/);
  const start = lines.findIndex((l) => l === `  ${job}:`);
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^ {2}[A-Za-z0-9_-]+:\s*$/.test(l));
  return rest.slice(0, end < 0 ? rest.length : end).join("\n");
}

describe("CI runs the touch tablet browser project", () => {
  // @covers FR-01.38
  it("the required smoke job also runs the tablet mode of the stack script", () => {
    const job = jobText(read(".github", "workflows", "ci.yml"), "e2e-smoke");
    expect(job).toContain("name: E2E smoke (gate)");
    // Whole lines: a commented-out step or one ending in `|| true` must not pass.
    expect(job).toMatch(/^ {8}run: bash \.github\/scripts\/e2e-stack\.sh smoke$/m);
    expect(job).toMatch(/^ {8}run: bash \.github\/scripts\/e2e-stack\.sh tablet$/m);
    expect(job).not.toContain("continue-on-error");
    // No step of this job is conditional except the report upload after a failure.
    expect(job.match(/^ {8}if: /gm)).toEqual(["        if: "]);
    expect(job).toContain("        if: failure()");
  });

  // @covers FR-01.38
  it("the tablet mode runs the whole tablet project and fails the step on a red test", () => {
    const sh = read(".github", "scripts", "e2e-stack.sh");
    expect(sh).toMatch(/^\s*tablet\) npx playwright test --project=tablet-touch \|\| STATUS=\$\? ;;$/m);
    expect(sh).toContain('exit "${STATUS}"');
  });

  // @covers FR-01.86
  it("only the two gate modes hand the server the stand-in for Claude Code, from the fixtures folder", () => {
    const sh = read(".github", "scripts", "e2e-stack.sh");
    const block = sh.slice(sh.indexOf('if [[ "${MODE}" == "tablet" || "${MODE}" == "smoke" ]]; then'));
    expect(block.slice(0, block.indexOf("\nfi\n"))).toContain("server/src/chat/fixtures/fake-claude.mjs");
    expect(sh.match(/SHIPWRIGHT_CHAT_CLI_OVERRIDE=/g)).toHaveLength(1);
    // The server's own launch line, not a comment and not the export for Playwright.
    expect(sh).toMatch(/^SHIPWRIGHT_E2E_ISOLATED=1 \\$/m);
    expect(sh.indexOf("unset SHIPWRIGHT_CHAT_CLI_OVERRIDE")).toBeGreaterThan(-1);
    expect(sh.indexOf("unset SHIPWRIGHT_CHAT_CLI_OVERRIDE")).toBeLessThan(sh.indexOf('if [[ "${MODE}" == "tablet" || "${MODE}" == "smoke" ]]; then'));
  });

  // @covers FR-01.38
  it("the tablet project exists in the Playwright configuration", () => {
    expect(read("client", "playwright.config.ts")).toContain("name: 'tablet-touch'");
  });
});
