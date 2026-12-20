/*
 * FR-01.86 unit 4, R-7 - meta-test: no server source file compares the `taskView` setting with "chat"
 * except the one decision module and the Settings route. Every reader goes through `taskViewOf` or
 * `settingAllowsChat`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EXEMPT = new Set(["chat/task-view.ts", "routes/settings.ts"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".ts") && !/\.(test|spec)\.ts$/.test(p) && !/[\\/](__tests__|fixtures)[\\/]/.test(p)) out.push(p);
  }
  return out;
}

const COMPARES = /\btaskView\b[^\n]{0,60}?[!=]==\s*["']chat["']|["']chat["']\s*[!=]==[^\n]{0,60}?\btaskView\b/;

describe("readers of the taskView setting", () => {
  // @covers FR-01.86
  it("no server file compares taskView with \"chat\" outside task-view.ts and the settings route", () => {
    const offenders = walk(SRC)
      .map((p) => relative(SRC, p).replace(/\\/g, "/"))
      .filter((rel) => !EXEMPT.has(rel))
      .filter((rel) => COMPARES.test(readFileSync(join(SRC, rel), "utf-8")));
    expect(offenders).toEqual([]);
  });

  // @covers FR-01.86
  it("the pattern catches the forms used before this change", () => {
    expect(COMPARES.test('if ((await deps.taskView().catch(() => undefined)) !== "chat") throw')).toBe(true);
    expect(COMPARES.test('chatSelected: (await w.readSettings()).taskView === "chat",')).toBe(true);
    expect(COMPARES.test('taskViewOf(setting, task) !== "chat"')).toBe(false);
  });
});
