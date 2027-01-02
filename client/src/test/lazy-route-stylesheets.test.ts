/*
 * Guard: a page that is loaded on demand must bring every stylesheet its classes need.
 *
 * Since route splitting a stylesheet imported by ONE page only exists after that page was visited. The assistant
 * page used `.ships-log` while only the Ship's Log imported it, so a direct load had no padding or layout
 * (iterate-2026-12-07-org-ui-fixes).
 *
 * Not caught (on purpose): class names assembled at run time, and the reverse leak (a sheet that stays loaded and
 * restyles a page visited later).
 *
 * A lazy part inside a page inherits that page's stylesheets (the page's chunk is already loaded when the part
 * is); pages loaded by `router.tsx` inherit only the global ones.
 *
 * Rule: for every stylesheet that is not global, its "anchor classes" (the first class of each selector) may only
 * be used by a lazy route, a lazy part, or the eager shell whose own static import graph imports that stylesheet.
 */
import { describe, expect, it } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const fs = (await import("node:fs" as string)) as any;
const path = (await import("node:path" as string)) as any;
const url = (await import("node:url" as string)) as any;

const SRC: string = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..");
type Read = (file: string) => string;
const readDisk: Read = (file) => fs.readFileSync(file, "utf8");

const stripComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

function resolveFile(from: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Static imports and re-exports; type-only ones load nothing at runtime. */
function staticImports(file: string, read: Read): string[] {
  const code = stripComments(read(file));
  const found: string[] = [];
  const pattern = /^\s*(?:import|export)\s+(?!type\s)(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']/gm;
  for (const m of code.matchAll(pattern)) {
    const target = resolveFile(file, m[1]!);
    if (target) found.push(target);
  }
  return found;
}

/** Parts loaded later from inside a module (`lazy`, `lazyNamed`, `lazyPage`). */
function lazyImports(file: string, read: Read): string[] {
  const code = stripComments(read(file));
  const found: string[] = [];
  for (const m of code.matchAll(/(?<!typeof\s)\bimport\(\s*["']([^"']+)["']\s*\)/g)) {
    const target = resolveFile(file, m[1]!);
    if (target) found.push(target);
  }
  return found;
}

function graph(entry: string, read: Read): { modules: string[]; css: Set<string> } {
  const seen = new Set<string>();
  const css = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.endsWith(".css")) {
      css.add(file);
      for (const m of read(file).matchAll(/^@import\s+["'](\.[^"']+)["']/gm)) queue.push(path.resolve(path.dirname(file), m[1]!));
    } else queue.push(...staticImports(file, read));
  }
  return { modules: [...seen].filter((f) => !f.endsWith(".css")), css };
}

function selectors(css: string): string[] {
  const out: string[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/@import[^;]+;/g, " ");
  for (const m of clean.matchAll(/([^{};]+)\{/g)) {
    const prelude = m[1]!.trim();
    if (prelude.startsWith("@") || /^(from|to|\d)/.test(prelude)) continue;
    out.push(...prelude.split(/,(?![^()]*\))/).map((s) => s.trim()));
  }
  return out;
}

const classesIn = (selector: string): string[] => [...selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]!);

function usedTokens(code: string): Set<string> {
  const tokens = new Set<string>();
  for (const m of stripComments(code).matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)) {
    for (const t of (m[1] ?? m[2] ?? m[3] ?? "").split(/\s+|\$\{|\}/)) if (t) tokens.add(t);
  }
  return tokens;
}

function allFiles(dir: string, ext: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e: any) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return allFiles(full, ext);
    return full.endsWith(ext) ? [full] : [];
  });
}

/** Deliberate exceptions, each with its reason. */
const ALLOWED = new Map<string, string>([
  ...["flightplan-mobile", "intent-wizard-panels"].map((sheet): [string, string] => [
    `main.tsx: components/common/SceneBackdrop.tsx uses .on-photo without components/wizard/IntentWizard/${sheet}.css`,
    "the wizard sheets only adjust their own elements below `.on-photo`; the class itself is styled globally",
  ]),
  [
    "pages/ShipsLogPage.tsx: components/wizard/IntentWizard/GradeRing.tsx uses .gring without components/wizard/IntentWizard/intent-wizard-panels.css",
    "ships-log.css carries its own `.ships-log .gring` copy of the ring rules",
  ],
]);

const rel = (f: string): string => path.relative(SRC, f).split(path.sep).join("/");

function violations(read: Read = readDisk): { entries: string[]; problems: string[] } {
  const main = graph(path.join(SRC, "main.tsx"), read);
  const global = main.css;
  const anchors = new Map<string, Set<string>>(); // class -> route-scoped stylesheets that start a selector with it
  for (const sheet of allFiles(SRC, ".css").filter((f) => !global.has(f))) {
    for (const selector of selectors(read(sheet))) {
      const first = classesIn(selector)[0];
      if (!first) continue; // also when a global sheet styles it: the route sheet may add rules that are then missing
      anchors.set(first, (anchors.get(first) ?? new Set()).add(sheet));
    }
  }

  const problems = new Set<string>();
  const entries: string[] = [];
  const queue: { entry: string; inherited: Set<string> }[] = [{ entry: path.join(SRC, "main.tsx"), inherited: global }];
  const done = new Set<string>();
  while (queue.length > 0) {
    const { entry, inherited } = queue.shift()!;
    // A part with two parents is checked once per distinct set of stylesheets, so the walk order cannot hide one.
    const key = `${entry}|${[...inherited].sort().join(",")}`;
    if (done.has(key)) continue;
    done.add(key);
    if (!entries.includes(rel(entry))) entries.push(rel(entry));
    const g = graph(entry, read);
    const available = new Set([...inherited, ...g.css]);
    for (const file of g.modules) {
      for (const token of usedTokens(read(file))) {
        for (const sheet of anchors.get(token) ?? []) {
          if (!available.has(sheet)) problems.add(`${rel(entry)}: ${rel(file)} uses .${token} without ${rel(sheet)}`);
        }
      }
      for (const part of lazyImports(file, read)) queue.push({ entry: part, inherited: file.endsWith("router.tsx") ? global : available });
    }
  }
  return { entries, problems: [...problems].filter((p) => !ALLOWED.has(p)).sort() };
}

describe("lazy routes bring their own stylesheets", () => {
  // @covers FR-01.71
  it("no route or lazy part uses a class whose stylesheet only another route imports", () => {
    const { entries, problems } = violations();
    expect(entries).toContain("pages/AssistantPage.tsx");
    expect(entries.length).toBeGreaterThan(14);
    expect(problems).toEqual([]);
  });

  // @covers FR-01.71
  it("catches the original defect class: a page without the stylesheets of the classes it uses", () => {
    const { problems } = violations((file) => {
      const code = readDisk(file);
      return ["components/wizard/AssistantWizard/AssistantWizardPage.tsx", "components/org/assistant/AssistantEditDialog.tsx"].includes(rel(file)) ? code.replace(/^import ".*intent-wizard.*$/gm, "") : code;
    });
    expect(problems.join("\n")).toContain("uses .wz without components/wizard/IntentWizard/intent-wizard.css");
  });
});
