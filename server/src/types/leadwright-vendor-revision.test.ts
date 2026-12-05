/*
 * leadwright-vendor-revision.test.ts — the recorded Leadwright revision agrees with the vendored contract and the
 * client, a CLI of another contract version is named incompatible, and (with a Leadwright checkout) the recorded
 * revision is a real commit the checkout's main contains (wake-session WU 4, FR-01.78).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { LEADWRIGHT_CLI_CONTRACT_VERSION } from "../core/leadwright-cli-client.js";
import {
  MIN_COMPATIBLE_LEADWRIGHT_CONTRACT_VERSION,
  MIN_COMPATIBLE_LEADWRIGHT_REVISION,
  VENDORED_LEADWRIGHT_REVISION,
  leadwrightCompatibility,
} from "./leadwright-vendor-revision.js";

const VENDOR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "vendor", "leadwright", "leadwright-cli-contract.json");
const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;

describe("the recorded Leadwright revision", () => {
  // @covers FR-01.78
  it("names the contract version the vendored contract and the client are built for, and the revisions are short commit ids", () => {
    const vendored = JSON.parse(readFileSync(VENDOR, "utf8")) as { contractVersion: number };
    expect(vendored.contractVersion).toBe(MIN_COMPATIBLE_LEADWRIGHT_CONTRACT_VERSION);
    expect(LEADWRIGHT_CLI_CONTRACT_VERSION).toBe(MIN_COMPATIBLE_LEADWRIGHT_CONTRACT_VERSION);
    for (const revision of [VENDORED_LEADWRIGHT_REVISION, MIN_COMPATIBLE_LEADWRIGHT_REVISION]) expect(revision).toMatch(/^[0-9a-f]{7,40}$/);
  });

  // @covers FR-01.78
  it("accepts the recorded contract version and names any other (older, newer, missing) as incompatible, with the revision to update to", () => {
    expect(leadwrightCompatibility(2)).toEqual({ compatible: true });
    for (const found of [1, 3, undefined, "2"]) {
      const verdict = leadwrightCompatibility(found);
      expect(verdict.compatible).toBe(false);
      if (!verdict.compatible) expect(verdict.reason).toContain(MIN_COMPATIBLE_LEADWRIGHT_REVISION);
    }
    const old = leadwrightCompatibility(1);
    if (!old.compatible) expect(old.reason).toMatch(/reports version 1/);
  });

  // @covers FR-01.78
  it.skipIf(!checkout)("with a Leadwright checkout: the recorded revisions are commits of its history and the minimum is not newer than the vendored one", () => {
    const git = (...args: string[]) => execFileSync("git", ["-C", checkout as string, ...args], { encoding: "utf8" });
    for (const revision of [VENDORED_LEADWRIGHT_REVISION, MIN_COMPATIBLE_LEADWRIGHT_REVISION]) expect(git("cat-file", "-t", revision).trim()).toBe("commit");
    expect(() => git("merge-base", "--is-ancestor", MIN_COMPATIBLE_LEADWRIGHT_REVISION, VENDORED_LEADWRIGHT_REVISION)).not.toThrow();
  });
});
