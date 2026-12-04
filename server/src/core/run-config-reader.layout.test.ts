import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { clearRunConfigReaderCache, readRunConfig, type ReadRunConfigDeps } from "./run-config-reader.js";
import { configPaths } from "./shipwright-config-path.js";

const FIXTURE_RAW = readFileSync(join(__dirname, "..", "test", "fixtures", "run-config-v2-sample.json"), "utf-8");
const ROOT = "/proj";
// Keys come from the code under test: it joins with "/", so path.join would not match on Windows.
const { current: NEW_PATH, legacy: OLD_PATH } = configPaths(ROOT, "shipwright_run_config.json");
const STUB = "SHIPWRIGHT-POINTER/1\nmoved_to: .shipwright/config/\nmin_plugin_version: 0.38.0\n";

/** A tiny in-memory file system keyed by the exact path the reader asks for. */
function fsWith(files: Record<string, string>, busy?: string): { deps: ReadRunConfigDeps; reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    deps: {
      stat: async (p) => {
        if (p === busy) throw Object.assign(new Error("busy"), { code: "EBUSY" });
        return p in files ? { mtimeMs: 1 } : null;
      },
      readFile: async (p) => {
        reads.push(p);
        if (!(p in files)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        return files[p];
      },
      sleep: async () => undefined,
      now: () => 1_000_000,
    },
  };
}

describe("readRunConfig - where the run config lives (release 0.38.0)", () => {
  beforeEach(() => clearRunConfigReaderCache());

  // @covers FR-01.03
  it("reads the new place when the project is migrated", async () => {
    const { deps, reads } = fsWith({ [NEW_PATH]: FIXTURE_RAW, [OLD_PATH]: STUB });
    const r = await readRunConfig(ROOT, deps);
    expect(r.status).toBe("ok");
    expect(reads).toEqual([NEW_PATH]);
  });

  // @covers FR-01.03
  it("still reads the root while the project is not migrated yet", async () => {
    const { deps, reads } = fsWith({ [OLD_PATH]: FIXTURE_RAW });
    const r = await readRunConfig(ROOT, deps);
    expect(r.status).toBe("ok");
    expect(reads).toEqual([OLD_PATH]);
  });

  // @covers FR-01.03
  it("reports a pointer stub as missing - a signpost is never parsed as a config", async () => {
    const { deps, reads } = fsWith({ [OLD_PATH]: STUB });
    const r = await readRunConfig(ROOT, deps);
    expect(r.status).toBe("missing");
    expect(reads).toEqual([OLD_PATH]); // it WAS read and rejected, not merely never found
  });

  // @covers FR-01.03
  // @covers FR-01.03
  it("serves the last-good read of the old place when the new place is briefly busy right after a migration", async () => {
    expect((await readRunConfig(ROOT, fsWith({ [OLD_PATH]: FIXTURE_RAW }).deps)).status).toBe("ok");
    const { deps } = fsWith({ [NEW_PATH]: FIXTURE_RAW, [OLD_PATH]: STUB }, NEW_PATH);
    expect((await readRunConfig(ROOT, deps)).status).toBe("ok");
  });

  // @covers FR-01.03
  it("is missing when neither place has the file", async () => {
    const { deps } = fsWith({});
    expect((await readRunConfig(ROOT, deps)).status).toBe("missing");
  });
});
