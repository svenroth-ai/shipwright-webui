/*
 * live-test-gate.test.ts — the WebUI's live-test gate (assistant-sessions WU 4A3).
 * Live tests start a real `claude` process and run only under
 * SHIPWRIGHT_WEBUI_LIVE_CLAUDE_TESTS=1. This keeps that pile visible and out of CI:
 *
 *  - FORWARD: every file the manifest (scripts/live-test-manifest.ts) names
 *    exists, is still gated by the shared `liveTestsRequested()` idiom, and
 *    reads the one gate variable;
 *  - REVERSE: every test file under server/src and client/src that uses the
 *    gating idiom is named in the manifest, so a new gated file without a
 *    manifest entry fails here instead of joining an untracked pile;
 *  - every proof names its requirement and a listed file, and every listed
 *    file has a proof;
 *  - NO CI workflow sets the gate variable or runs the live script;
 *  - the gate is documented (docs/live-tests.md names the variable and the command).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { LIVE_GATE_ENV, LIVE_PROOFS, LIVE_TEST_FILES, PENDING_LIVE_PROOFS } from "../../scripts/live-test-manifest.js";

const REPO_ROOT = path.join(import.meta.dirname, "..", "..");
const GATING_MARKER = "function liveTestsRequested(";
const SELF = path.join("server", "src", "live-test-gate.test.ts");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

const rel = (file: string) => path.relative(REPO_ROOT, file).split(path.sep).join("/");

describe("live-test manifest", () => {
  // @covers FR-01.10
  it.each([...LIVE_TEST_FILES])("%s exists, is gated by liveTestsRequested() and reads the gate variable", (file) => {
    const content = readFileSync(path.join(REPO_ROOT, file), "utf8");
    expect(content).toContain(GATING_MARKER);
    expect(content).toContain(LIVE_GATE_ENV);
    expect(content).toMatch(/describe\.skipIf\(!liveTestsRequested\(\)\)/);
  });

  // @covers FR-01.10
  it("lists exactly the test files that use the gating idiom: no gated file is missing from the manifest", () => {
    const gated = [...walk(path.join(REPO_ROOT, "server", "src")), ...walk(path.join(REPO_ROOT, "client", "src"))]
      .filter((f) => rel(f) !== SELF.split(path.sep).join("/"))
      .filter((f) => readFileSync(f, "utf8").includes(GATING_MARKER))
      .map(rel)
      .sort();
    expect(gated).toEqual([...LIVE_TEST_FILES].sort());
    // A test that reads the gate variable without the shared idiom is caught too.
    const readsGate = [...walk(path.join(REPO_ROOT, "server", "src")), ...walk(path.join(REPO_ROOT, "client", "src"))]
      .filter((f) => rel(f) !== SELF.split(path.sep).join("/") && !rel(f).endsWith("start-in-terminal.contract.test.ts"))
      .filter((f) => readFileSync(f, "utf8").includes(LIVE_GATE_ENV))
      .map(rel)
      .sort();
    expect(readsGate).toEqual([...LIVE_TEST_FILES].sort());
  });

  // @covers FR-01.10
  it("every proof names its requirement and a listed file, and every listed file has a proof", () => {
    expect(LIVE_PROOFS.length).toBeGreaterThan(0);
    for (const proof of LIVE_PROOFS) {
      expect(proof.requirement.trim()).not.toBe("");
      expect(proof.note.trim()).not.toBe("");
      expect(proof.files.length).toBeGreaterThan(0);
      for (const file of proof.files) expect(LIVE_TEST_FILES).toContain(file);
    }
    const proven = new Set(LIVE_PROOFS.flatMap((p) => p.files));
    for (const file of LIVE_TEST_FILES) expect(proven.has(file), `${file} proves no requirement`).toBe(true);
  });
});

describe("live files are kept out of the ordinary test run", () => {
  // @covers FR-01.10
  it.each([...LIVE_TEST_FILES])("%s is named *.live.test.ts, which the default config excludes and the live config selects", (file) => {
    expect(file).toMatch(/\.live\.test\.ts$/);
    const main = readFileSync(path.join(REPO_ROOT, "server", "vitest.config.ts"), "utf8");
    expect(main).toContain('"**/*.live.test.ts"');
    expect(main).toMatch(/exclude:/);
    const live = readFileSync(path.join(REPO_ROOT, "server", "vitest.live.config.ts"), "utf8");
    expect(live).toContain('include: ["**/*.live.test.ts"]');
  });

  // @covers FR-01.10
  it("every file named *.live.test.ts is in the manifest (and no manifest file is named like an ordinary test)", () => {
    // server/src only: the client has an unrelated AdoptResult.live.test.tsx ("live" there means a live region).
    const named = walk(path.join(REPO_ROOT, "server", "src"))
      .filter((f) => /\.live\.test\.tsx?$/.test(f))
      .map(rel)
      .sort();
    expect(named).toEqual([...LIVE_TEST_FILES].sort());
  });

  // @covers FR-01.10
  it("the live proofs still to write stay listed, each in words", () => {
    expect(PENDING_LIVE_PROOFS.length).toBeGreaterThan(0);
    for (const p of PENDING_LIVE_PROOFS) expect(p.trim().length).toBeGreaterThan(20);
  });
});

describe("the live gate stays out of CI", () => {
  const workflowDir = path.join(REPO_ROOT, ".github", "workflows");
  const workflows = readdirSync(workflowDir).filter((n) => /\.ya?ml$/.test(n));

  // @covers FR-01.10
  it("there are workflow files to check", () => {
    expect(workflows.length).toBeGreaterThan(0);
  });

  // @covers FR-01.10
  it.each(workflows)("%s neither sets the live gate nor runs the live script", (name) => {
    const text = readFileSync(path.join(workflowDir, name), "utf8");
    expect(text).not.toContain(LIVE_GATE_ENV);
    expect(text).not.toMatch(/test:live/);
    expect(text).not.toMatch(/run-live-tests/);
    expect(text).not.toMatch(/live-test-manifest/);
    expect(text).not.toMatch(/vitest\.live\.config/);
    expect(text).not.toMatch(/\.live\.test/);
  });

  // @covers FR-01.10
  it.each([...LIVE_TEST_FILES])("%s: the gate is closed when the variable is not set (it compares exactly that variable to 1)", (file) => {
    const content = readFileSync(path.join(REPO_ROOT, file), "utf8");
    expect(content).toMatch(new RegExp(`process\\.env\\.${LIVE_GATE_ENV}\\s*===\\s*"1"`));
  });
});

describe("the live gate is documented", () => {
  // @covers FR-01.10
  it("docs/live-tests.md names the variable, the command and the manifest", () => {
    const doc = readFileSync(path.join(REPO_ROOT, "docs", "live-tests.md"), "utf8");
    expect(doc).toContain(LIVE_GATE_ENV);
    expect(doc).toContain("npm run test:live");
    expect(doc).toContain("scripts/live-test-manifest.ts");
  });
});
