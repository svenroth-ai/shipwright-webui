/* What the project's core can do is read from `capabilities` of its status, through the reader's cache (FR-01.01). */
import { describe, expect, it, vi } from "vitest";

import { swCapabilityProbe, swRequireCapability } from "./sw-capabilities.js";
import { createSwStatusReader, type SwRun } from "./sw-status-reader.js";

const status = (extra: object = {}) => JSON.stringify({ schema_version: 1, changes: [], ...extra });
const listing = status({ capabilities: ["runner-outcome-models", "start-fix"] });
const reading = (answer: () => string) => {
  const run = vi.fn<SwRun>(async () => answer());
  return { run, reader: createSwStatusReader({ run }) };
};

describe("a capability a write depends on", () => {
  // @covers FR-01.01
  it("costs no sw call where the held status lists it, and one read where none is held", async () => {
    const { run, reader } = reading(() => listing);
    expect(await swRequireCapability("/p", "start-fix", reader)).toEqual({ listed: true, error: null });
    expect(run).toHaveBeenCalledTimes(1);
    expect(await swRequireCapability("/p", "start-fix", reader)).toEqual({ listed: true, error: null });
    expect(run).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.01
  it.each([
    ["no field", status()],
    ["another identifier only", status({ capabilities: ["runner-outcome-models"] })],
    ["a sentence instead of a list", status({ capabilities: "start-fix" })],
    ["a part of an identifier", status({ capabilities: ["start-fix-later"] })],
  ])("is not listed with %s", async (_what, output) => {
    const { reader } = reading(() => output);
    expect(await swRequireCapability("/p", "start-fix", reader)).toEqual({ listed: false, error: null });
  });

  // @covers FR-01.01
  it("is not confirmed by a status older than a failed read, and says why it failed", async () => {
    let fail = false;
    const { run, reader } = reading(() => {
      if (fail) throw new Error("git is busy");
      return listing;
    });
    await reader.refresh("/p");
    fail = true;
    await reader.refresh("/p");
    expect(await swRequireCapability("/p", "start-fix", reader)).toEqual({ listed: false, error: "git is busy" });
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe("a capability asked about while a step runs", () => {
  // @covers FR-01.86
  it("never waits, is read once by the reader, and stays yes once it was", async () => {
    let fail = false;
    const { run, reader } = reading(() => {
      if (fail) throw new Error("gone");
      return listing;
    });
    const probe = swCapabilityProbe("/p", "runner-outcome-models", reader);
    expect(probe()).toBe(false);
    await expect.poll(probe).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    fail = true;
    await reader.refresh("/p");
    expect(probe()).toBe(true);
  });

  // @covers FR-01.86
  it("is no without a project, and reads nothing", () => {
    const { run, reader } = reading(() => listing);
    expect(swCapabilityProbe(undefined, "runner-outcome-models", reader)()).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});
