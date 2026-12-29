/*
 * The first status read of a 2.0 project starts before its board is opened.
 * Invented projects only.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { primeAllSwStatus } from "./sw-prime.js";
import type { SwProject } from "./sw-board.js";

const dir = mkdtempSync(path.join(tmpdir(), "sw-prime-"));
writeFileSync(path.join(dir, "sw.py"), "");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("priming the Shipwright 2.0 status", () => {
  // @covers FR-01.01
  it("primes 2.0 projects with sw.py only and drops a project that is no longer 2.0", () => {
    const list: SwProject[] = [
      { id: "old", path: dir, settings: {} },
      { id: "bare", path: path.join(dir, "none"), settings: { shipwrightVersion: "2.0" } },
      { id: "new", path: dir, settings: { shipwrightVersion: "2.0" } },
    ];
    const primed: Array<[string, () => boolean]> = [];
    const projects = { getAll: () => list, getById: (id: string) => list.find((p) => p.id === id) };
    primeAllSwStatus(projects, { prime: (p, wanted) => primed.push([p, wanted]) });
    expect(primed.map(([p]) => p)).toEqual([dir]);
    const [, wanted] = primed[0];
    expect(wanted()).toBe(true);
    list[2] = { id: "new", path: dir, settings: { shipwrightVersion: "1.0" } };
    expect(wanted()).toBe(false);
  });
});
