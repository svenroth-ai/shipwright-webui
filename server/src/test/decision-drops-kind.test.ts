/**
 * Every waiting decision drop carries an explicit, valid `kind`.
 *
 * Shipwright's release step (`aggregate_decisions.py`) reads `kind` from each
 * drop in `.shipwright/agent_docs/decision-drops/`: `finished-work` keeps its
 * text in the log but leaves it out of the in-force index. A drop without
 * `kind` counts as a decision, so a missing field would silently put finished
 * work back into the index an agent reads. It must also answer the replace
 * question exactly once: `supersedes` (ADR ids) or `supersedes_none: true`,
 * and finished work can never replace a decision.
 *
 * Drops are deleted at release, so an empty folder passes; the subfolders
 * (`bullets/`, `routing/`) hold other records and are not drops.
 */

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dropsDir = path.resolve(here, "../../../.shipwright/agent_docs/decision-drops");

const KINDS = ["decision", "finished-work"];

const dropFiles = fs.existsSync(dropsDir)
  ? fs
      .readdirSync(dropsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => entry.name)
      .sort()
  : [];

describe("waiting decision drops carry kind and a replace answer", () => {
  // Always one test, so an empty folder (after a release) is a pass, not "no test found".
  // @covers FR-01.01
  it("finds the drops folder readable", () => {
    expect(Array.isArray(dropFiles)).toBe(true);
  });

  for (const name of dropFiles) {
    it(name, () => {
      const drop = JSON.parse(fs.readFileSync(path.join(dropsDir, name), "utf8")) as Record<
        string,
        unknown
      >;
      expect(KINDS, `${name}: kind must be one of ${KINDS.join(", ")}`).toContain(drop.kind);

      const hasSupersedes = "supersedes" in drop;
      const hasNone = "supersedes_none" in drop;
      expect(hasSupersedes !== hasNone, `${name}: exactly one of supersedes or supersedes_none`).toBe(
        true,
      );
      if (hasNone) expect(drop.supersedes_none).toBe(true);
      if (hasSupersedes) {
        const ids = drop.supersedes as unknown;
        expect(Array.isArray(ids) && ids.length > 0, `${name}: supersedes lists ADR ids`).toBe(true);
        for (const id of ids as unknown[]) expect(String(id)).toMatch(/^ADR-\d+$/);
      }
      if (drop.kind === "finished-work") {
        expect(hasSupersedes, `${name}: finished work cannot replace a decision`).toBe(false);
      }
    });
  }
});
