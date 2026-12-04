import { describe, expect, it } from "vitest";

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  configPaths,
  hasConfig,
  isPointerStub,
  isSymlinkedConfig,
  logicalConfigKey,
  pickConfigPath,
  resolveConfigPath,
  SHIPWRIGHT_CONFIG_DIR,
} from "./shipwright-config-path.js";
import { pipelineRevPaths } from "./mission-context/slice3-sources.js";

const NAME = "shipwright_run_config.json";
const present = (...paths: string[]) => (p: string) => paths.includes(p);

describe("shipwright-config-path", () => {
  // @covers FR-01.03
  it("names the new place under .shipwright/config and the legacy one at the root", () => {
    expect(SHIPWRIGHT_CONFIG_DIR).toBe(".shipwright/config");
    expect(configPaths("/p", NAME)).toEqual({
      current: `/p/.shipwright/config/${NAME}`,
      legacy: `/p/${NAME}`,
    });
  });

  // @covers FR-01.03
  it("resolveConfigPath prefers the new place, falls back to the root, and never invents a path", () => {
    const { current, legacy } = configPaths("/p", NAME);
    expect(resolveConfigPath("/p", NAME, present(current, legacy))).toBe(current);
    expect(resolveConfigPath("/p", NAME, present(legacy))).toBe(legacy);
    expect(resolveConfigPath("/p", NAME, present())).toBe(legacy);
  });

  // @covers FR-01.03
  it("hasConfig is true at either place and false when neither has the file", () => {
    const { current, legacy } = configPaths("/p", NAME);
    expect(hasConfig("/p", NAME, present(current))).toBe(true);
    expect(hasConfig("/p", NAME, present(legacy))).toBe(true);
    expect(hasConfig("/p", NAME, present())).toBe(false);
  });

  // @covers FR-01.03
  it("isPointerStub recognises the stub a migrated project leaves, and nothing else", () => {
    expect(isPointerStub("SHIPWRIGHT-POINTER/1\nmoved_to: .shipwright/config/\n")).toBe(true);
    expect(isPointerStub("\uFEFF  SHIPWRIGHT-POINTER/1")).toBe(true);
    expect(isPointerStub(JSON.stringify({ schemaVersion: 2 }))).toBe(false);
    expect(isPointerStub("SHIPWRIGHT-POINTER/2\nmoved_to: later\n")).toBe(true);
    expect(isPointerStub("")).toBe(false);
  });

  describe("pickConfigPath", () => {
    const wait = async () => undefined;
    const { current, legacy } = configPaths("/p", NAME);

    // @covers FR-01.03
    it("takes the new place when it exists", async () => {
      expect(await pickConfigPath("/p", NAME, async () => ({ mtimeMs: 1 }), wait)).toBe(current);
    });

    // @covers FR-01.03
    it("falls back to the root when the new place is stably absent", async () => {
      expect(await pickConfigPath("/p", NAME, async () => null, wait)).toBe(legacy);
    });

    // @covers FR-01.03
    it("falls to the root on a stable fault that existsSync also reads as absent (ENOTDIR)", async () => {
      const notDir = async () => {
        throw Object.assign(new Error("not a directory"), { code: "ENOTDIR" });
      };
      expect(await pickConfigPath("/p", NAME, notDir, wait)).toBe(legacy);
    });

    // @covers FR-01.03
    it("keeps the NEW place on a transient rename-window fault, so the caller serves last-good instead of reading a root stub", async () => {
      const busy = async () => {
        throw Object.assign(new Error("busy"), { code: "EBUSY" });
      };
      expect(await pickConfigPath("/p", NAME, busy, wait)).toBe(current);
    });
  });

  // @covers FR-01.03
  // @covers FR-01.03
  it("isSymlinkedConfig sees a link at the file, the config folder or .shipwright, and nothing else", () => {
    const root = mkdtempSync(join(tmpdir(), "shipwright-config-link-"));
    try {
      mkdirSync(join(root, "real", "config"), { recursive: true });
      writeFileSync(join(root, "real", "config", NAME), "{}");
      writeFileSync(join(root, "plain.json"), "{}");
      let linked = true;
      try {
        symlinkSync(join(root, "real"), join(root, ".shipwright"), "dir");
      } catch {
        linked = false; // no symlink right here (Windows without the privilege): the plain cases still run
      }
      expect(isSymlinkedConfig(root, join(root, "plain.json"))).toBe(linked);
      if (linked) expect(isSymlinkedConfig(root, join(root, ".shipwright", "config", NAME))).toBe(true);
      expect(isSymlinkedConfig(join(root, "real"), join(root, "real", "config", NAME))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // @covers FR-01.03
  it("logicalConfigKey gives both places of one config the same key", () => {
    expect(logicalConfigKey("/p/.shipwright/config/shipwright_run_config.json")).toBe(logicalConfigKey("/p/shipwright_run_config.json"));
  });

  // @covers FR-01.03
  it("logicalConfigKey keeps a project that sits inside a config-named folder apart from its parent's sibling", () => {
    const nested = logicalConfigKey("/p/.shipwright/config/child/shipwright_run_config.json");
    expect(nested).not.toBe(logicalConfigKey("/p/child/shipwright_run_config.json"));
    expect(logicalConfigKey("/p/.shipwright/config/child/.shipwright/config/shipwright_run_config.json"))
      .toBe("/p/.shipwright/config/child/shipwright_run_config.json");
  });

  // @covers FR-01.03
  it("pipelineRevPaths watches both places (an absent one included)", () => {
    const paths = pipelineRevPaths("/proj").map((p) => p.replaceAll("\\", "/"));
    expect(paths).toContain(`/proj/.shipwright/config/${NAME}`);
    expect(paths).toContain(`/proj/${NAME}`);
  });
});
