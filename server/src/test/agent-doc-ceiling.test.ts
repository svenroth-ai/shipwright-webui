/**
 * The always-loaded agent docs stay under the byte ceiling, and the ceiling is blocking here.
 *
 * Every session loads these docs whole, so a doc past the ceiling is read in part and the rest is
 * silently lost. Shipwright's checker (`check_agent_doc_ceiling.py`) measures each doc and exits 1
 * in blocking mode when one is over; a project turns blocking on with `agent_doc_ceiling.blocking`
 * in `.shipwright/config/shipwright_iterate_config.json`. This test is the CI side of that: the
 * switch stays on, and the docs that live in this repository fit. The constitution (the fifth doc)
 * ships with Shipwright and is measured by the checker, not here.
 */

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");

// Same value as `agent_doc_ceiling.max_bytes` in Shipwright's shared/config/conventions.json.
const MAX_BYTES = 80000;

const DOCS = [
  ".shipwright/agent_docs/conventions.md",
  ".shipwright/agent_docs/architecture.md",
  ".shipwright/agent_docs/decision_log_index.md",
  "CLAUDE.md",
];

describe("always-loaded agent doc size ceiling", () => {
  // @covers FR-01.01
  it("is blocking for this project", () => {
    const cfg = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, ".shipwright/config/shipwright_iterate_config.json"),
        "utf8",
      ),
    ) as { agent_doc_ceiling?: { blocking?: unknown } };
    expect(cfg.agent_doc_ceiling?.blocking).toBe(true);
  });

  for (const doc of DOCS) {
    // @covers FR-01.01
    it(`${doc} fits ${MAX_BYTES} bytes`, () => {
      const file = path.join(repoRoot, doc);
      expect(fs.existsSync(file), `${doc} must exist`).toBe(true);
      expect(fs.statSync(file).size).toBeLessThanOrEqual(MAX_BYTES);
    });
  }
});
