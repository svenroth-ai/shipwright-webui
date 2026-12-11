import { describe, expect, it } from "vitest";

import {
  readGlobalSettings,
  DEFAULT_GLOBAL_SETTINGS,
  migrateLegacyRuntimeDefault,
} from "./settings-reader.js";

describe("readGlobalSettings", () => {
  it("returns defaults when the file doesn't exist", async () => {
    const result = await readGlobalSettings("/x/settings.json", {
      existsSync: () => false,
      readFile: async () => { throw new Error("should not be called"); },
    });
    expect(result).toEqual(DEFAULT_GLOBAL_SETTINGS);
  });

  // PR-review finding, iterate-2026-09-23 fourth round — a fresh install
  // (no settings.json yet) must expose `runtimeDefault: "claude"` directly,
  // never the removed `codexRuntimeDefault` key, so the rename is complete
  // even before any settings.json exists on disk.
  it("a fresh install's defaults use only the renamed runtimeDefault field", async () => {
    const result = await readGlobalSettings("/x/settings.json", {
      existsSync: () => false,
      readFile: async () => { throw new Error("should not be called"); },
    });
    expect(result.runtimeDefault).toBe("claude");
    expect(result).not.toHaveProperty("codexRuntimeDefault");
  });

  // @covers FR-01.74
  it("merges stored settings without the retired stall timeout", async () => {
    const result = await readGlobalSettings("/x/settings.json", {
      existsSync: () => true,
      readFile: async () => JSON.stringify({ runtimeDefault: "codex", codexStallTimeoutMinutes: 20 }),
    });
    expect(result).toMatchObject({
      ...DEFAULT_GLOBAL_SETTINGS,
      runtimeDefault: "codex",
    });
    expect(result).not.toHaveProperty("codexStallTimeoutMinutes");
  });

  it("falls back to defaults on malformed JSON", async () => {
    const result = await readGlobalSettings("/x/settings.json", {
      existsSync: () => true,
      readFile: async () => "{not json",
    });
    expect(result).toEqual(DEFAULT_GLOBAL_SETTINGS);
  });

  it("migrates a pre-rename codexRuntimeDefault to runtimeDefault (PR-review finding, iterate-2026-09-23)", async () => {
    const result = await readGlobalSettings("/x/settings.json", {
      existsSync: () => true,
      readFile: async () => JSON.stringify({ codexRuntimeDefault: "codex" }),
    });
    expect(result.runtimeDefault).toBe("codex");
  });

  it("prefers a present runtimeDefault over the legacy key", async () => {
    const result = await readGlobalSettings("/x/settings.json", {
      existsSync: () => true,
      readFile: async () =>
        JSON.stringify({ codexRuntimeDefault: "codex", runtimeDefault: "claude" }),
    });
    expect(result.runtimeDefault).toBe("claude");
  });
});

describe("migrateLegacyRuntimeDefault", () => {
  it("ignores a legacy value that isn't claude/codex", () => {
    expect(migrateLegacyRuntimeDefault({ codexRuntimeDefault: "bogus" })).toEqual({
      codexRuntimeDefault: "bogus",
    });
  });

  it("is a no-op when neither field is present", () => {
    expect(migrateLegacyRuntimeDefault({ port: 3847 })).toEqual({ port: 3847 });
  });
});
