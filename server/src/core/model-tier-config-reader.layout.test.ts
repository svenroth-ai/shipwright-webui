import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { readModelTierConfig } from "./model-tier-config-reader.js";

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true })));

function projectRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "shipwright-model-config-layout-"));
  roots.push(root);
  return root;
}

describe("readModelTierConfig - config layout (release 0.38.0)", () => {
  // @covers FR-01.03
  it("reads the new place and prefers it over a leftover root file", () => {
    const root = projectRoot();
    mkdirSync(join(root, ".shipwright", "config"), { recursive: true });
    writeFileSync(join(root, ".shipwright", "config", "shipwright_model_config.json"), JSON.stringify({ review: "opus" }));
    writeFileSync(join(root, "shipwright_model_config.json"), JSON.stringify({ review: "haiku" }));

    expect(readModelTierConfig(root).tiers.review).toEqual({ tier: "opus", source: "project_config" });
  });

  // @covers FR-01.03
  it("falls back to the root while the project is not migrated yet", () => {
    const root = projectRoot();
    writeFileSync(join(root, "shipwright_model_config.json"), JSON.stringify({ review: "haiku" }));

    expect(readModelTierConfig(root).tiers.review).toEqual({ tier: "haiku", source: "project_config" });
  });
});
