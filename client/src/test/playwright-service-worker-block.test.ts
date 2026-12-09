/*
 * Meta-test (FR-01.38, unit pwa; campaign brief section 7): a service worker must never register on any stack a
 * Playwright config drives, least of all the live ones. Every config blocks them; the only specs that opt in are the
 * pwa specs, which runs on the isolated stack only.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const client = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(p, "utf8");
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

// @covers FR-01.38
describe("Playwright and service workers", () => {
  const configs = fs.readdirSync(client).filter((f) => /^playwright.*\.config\.ts$/.test(f));

  it("finds the configs", () => {
    expect(configs).toContain("playwright.config.ts");
    expect(configs.length).toBeGreaterThanOrEqual(5);
  });

  it.each(configs)("%s blocks service workers", (name) => {
    expect(read(path.join(client, name))).toMatch(/serviceWorkers:\s*["']block["']/);
  });

  it("only the pwa specs allow them", () => {
    const allowing = walk(path.join(client, "e2e"))
      .filter((f) => /\.(ts|mjs)$/.test(f) && /serviceWorkers:\s*["']allow["']/.test(read(f)))
      .map((f) => path.relative(client, f).split(path.sep).join("/"));
    expect(allowing).toEqual(["e2e/flows/120-pwa.spec.ts", "e2e/flows/121-pwa-updates.spec.ts"]);
  });
});
