/*
 * no-legacy-org-reads.test.ts — assistant-sessions WU B1 acceptance: no
 * server module outside tests reads org-chart.json or daemon-config.json for
 * per-assistant data. Leadwright keeps every assistant in
 * `<leadsRoot>/leadwright.json` (read by `core/leadwright-state-reader.ts`);
 * the two legacy files are no longer read by Leadwright itself (LW 0A2).
 *
 * The scan is over CODE, not prose: comments are stripped before matching,
 * because headers legitimately explain what the file used to read.
 *
 * The legacy lead-setup wizard's verdict route reads the existing assistants
 * from leadwright.json too, and its write path is gone: WU B2 froze every
 * legacy write (409 "moved to leadwright.json"). The one module that still
 * names either legacy file is the freeze itself, `legacy-write-freeze.ts`,
 * which names them only to refuse a write. Any other production module
 * naming either file, the chart-path setting, or a legacy reader module
 * fails this test.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SERVER_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/**
 * The only production modules allowed to name either legacy file, neither
 * for per-assistant data: the freeze that refuses legacy writes (WU B2), and
 * the operator-secret reader, which reads the daemon config's `secretsDir`
 * only, as Leadwright's secrets contract prescribes.
 */
// core/leadwright-cli-env.ts (WU 4A1) reads the daemon config the CLI child will load, only to
// refuse a call whose config names another leads folder or task list; it never reads assistants from it.
const LEGACY_WRITE_MODULES = ["core/leadwright-cli-env.ts", "core/leadwright-operator-secret.ts", "external/org/legacy-write-freeze.ts"];

function isTestFile(rel: string): boolean {
  return (
    rel.endsWith(".test.ts") ||
    rel.endsWith(".test-fixtures.ts") ||
    rel.includes("/__tests__/") ||
    rel.startsWith("test/")
  );
}

function productionSources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === "vendor") continue;
        walk(abs);
      } else if (ent.name.endsWith(".ts")) {
        const rel = path.relative(SERVER_SRC, abs).split(path.sep).join("/");
        if (!isTestFile(rel)) out.push(rel);
      }
    }
  };
  walk(SERVER_SRC);
  return out.sort();
}

/** Drops block comments, whole-line `//` comments and trailing ` // ...` comments. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .filter((line) => !/^\s*\/\//.test(line))
    .map((line) => line.replace(/\s\/\/\s.*$/, ""))
    .join("\n");
}

const LEGACY_FILE_RE = /\b(org-chart|daemon-config)\.json\b/;
const LEGACY_READER_IMPORT_RE =
  /from\s+["'][^"']*\/(org-chart-full-read|daemon-config-read|existing-charters-read)\.js["']/;

describe("WU B1 — no per-assistant reads of org-chart.json / daemon-config.json", () => {
  const sources = productionSources();

  // @covers FR-01.71
  it("scans a real, non-trivial set of server modules (an empty scan must never pass)", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources).toContain("core/leadwright-state-reader.ts");
  });

  // @covers FR-01.71
  it("only the legacy-write freeze and the secrets-folder lookup name either file in code", () => {
    const offenders = sources.filter((rel) =>
      LEGACY_FILE_RE.test(stripComments(readFileSync(path.join(SERVER_SRC, rel), "utf8"))),
    );
    expect(offenders).toEqual(LEGACY_WRITE_MODULES);
  });

  // @covers FR-01.71
  it("no production module names the legacy chart-path setting", () => {
    // The scan is lexical: besides the literal filenames it also catches the
    // daemon-config key that carries the chart's path, so a filename built
    // from that setting cannot slip past it.
    const users = sources.filter((rel) =>
      /\borgChartPath\b/.test(stripComments(readFileSync(path.join(SERVER_SRC, rel), "utf8"))),
    );
    expect(users).toEqual([]);
  });

  // @covers FR-01.71
  it("no production module imports a legacy reader module", () => {
    const importers = sources.filter((rel) =>
      LEGACY_READER_IMPORT_RE.test(readFileSync(path.join(SERVER_SRC, rel), "utf8")),
    );
    expect(importers).toEqual([]);
  });

  // @covers FR-01.71
  it("the comment stripper keeps code and drops prose (so the scan cannot be fooled either way)", () => {
    const src = [
      "/* reads `org-chart.json` */",
      "// org-chart.json in a line comment",
      'const url = "http://x"; // trailing org-chart.json',
      'const p = join(root, "org-chart.json");',
    ].join("\n");
    const code = stripComments(src);
    expect(code).toContain('"http://x"');
    expect(code.match(new RegExp(LEGACY_FILE_RE, "g"))).toHaveLength(1);
  });
});
