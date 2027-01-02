/* What a core can do is read from `capabilities` of its status: the project's core, or a change's working copy. */
import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "./cli-child-spawn.js";
import { swKnownStepModelCapabilities, swRequireCapability, swStepModelCapabilities, swWorktreeCapabilities } from "./sw-capabilities.js";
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

describe("a capability of the core in a change's working copy", () => {
  const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
  let folder = 0;
  const copy = () => `/wt/${++folder}`;
  /** Stands for git and for that copy's `sw`. */
  const core = (state: { head: string; output: string; code?: number }) =>
    vi.fn<CliChildSpawnFn>(async (command) =>
      command === "git" ? ok(`${state.head}\n`) : { code: state.code ?? 0, stdout: state.output, stderr: "" });
  const reads = (spawn: ReturnType<typeof core>) => spawn.mock.calls.filter(([command]) => command !== "git").length;
  const asks = async (worktree: string, spawn: CliChildSpawnFn) => (await swWorktreeCapabilities(worktree, spawn))("runner-outcome-models");

  // @covers FR-01.86
  it("is read in that copy, once per HEAD", async () => {
    const state = { head: "a", output: status() };
    const spawn = core(state);
    const worktree = copy();
    expect(await asks(worktree, spawn)).toBe(false);
    expect(spawn.mock.calls.at(-1)![2]).toMatchObject({ cwd: worktree });
    state.output = listing;
    expect(await asks(worktree, spawn)).toBe(false); // same HEAD: not read again
    expect(reads(spawn)).toBe(1);
    state.head = "b";
    expect(await asks(worktree, spawn)).toBe(true);
    expect(await asks(worktree, spawn)).toBe(true);
    expect(reads(spawn)).toBe(2);
  });

  // @covers FR-01.86
  it("is a no where the read fails, and is read again at the next step", async () => {
    const state = { head: "a", output: "", code: 1 };
    const spawn = core(state);
    const worktree = copy();
    expect(await asks(worktree, spawn)).toBe(false);
    Object.assign(state, { output: listing, code: 0 });
    expect(await asks(worktree, spawn)).toBe(true);
    expect(reads(spawn)).toBe(2);
  });

  // @covers FR-01.86
  it("tells the two capabilities of a step apart", async () => {
    expect(await swStepModelCapabilities(copy(), core({ head: "a", output: listing }))).toEqual({ outcomeModels: true, modelLines: false });
    const both = status({ capabilities: ["runner-model-lines", "runner-outcome-models"] });
    expect(await swStepModelCapabilities(copy(), core({ head: "a", output: both }))).toEqual({ outcomeModels: true, modelLines: true });
  });

  // @covers FR-01.86
  it("knows both without waiting only once listed, and a failed read of a later HEAD takes neither back", async () => {
    const both = status({ capabilities: ["runner-model-lines", "runner-outcome-models"] });
    const state = { head: "a", output: both, code: 0 };
    const spawn = core(state);
    const worktree = copy();
    expect(swKnownStepModelCapabilities(worktree)).toBeNull();
    await swStepModelCapabilities(worktree, spawn);
    expect(swKnownStepModelCapabilities(worktree)).toEqual({ outcomeModels: true, modelLines: true });
    Object.assign(state, { head: "b", output: "", code: 1 });
    expect(await swStepModelCapabilities(worktree, spawn)).toEqual({ outcomeModels: true, modelLines: true });
    // A read that answers without one does take it back.
    Object.assign(state, { head: "c", output: listing, code: 0 });
    expect(await swStepModelCapabilities(worktree, spawn)).toEqual({ outcomeModels: true, modelLines: false });
    expect(swKnownStepModelCapabilities(worktree)).toBeNull();
  });

  // @covers FR-01.86
  it("tells a failed read, which leaves it unknown, from an answer that lists less", async () => {
    const state = { head: "a", output: "", code: 1 };
    const spawn = core(state);
    const worktree = copy();
    expect(await swStepModelCapabilities(worktree, spawn)).toBeNull();
    expect(await swStepModelCapabilities(copy(), async () => ({ code: 128, stdout: "", stderr: "" }))).toBeNull();
    Object.assign(state, { output: status(), code: 0 });
    expect(await swStepModelCapabilities(worktree, spawn)).toEqual({ outcomeModels: false, modelLines: false });
    // An earlier answer without the list says nothing about a later HEAD that cannot be read.
    Object.assign(state, { head: "b", output: "", code: 1 });
    expect(await swStepModelCapabilities(worktree, spawn)).toBeNull();
  });

  // @covers FR-01.86
  it("gives git and the status one bound together", async () => {
    let now = 0;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    const spawn = vi.fn<CliChildSpawnFn>(async (command) => {
      if (command === "git") now += 30;
      return ok(command === "git" ? "a\n" : listing);
    });
    await swWorktreeCapabilities(copy(), spawn, 100);
    clock.mockRestore();
    expect(spawn.mock.calls.map(([, , options]) => options.timeoutMs)).toEqual([100, 70]);
  });

  // @covers FR-01.86
  it("is a no where the read times out or HEAD cannot be told", async () => {
    const slow: CliChildSpawnFn = async (command) =>
      command === "git" ? ok("a\n") : { code: null, stdout: "", stderr: "", spawnError: "timeout" };
    expect(await asks(copy(), slow)).toBe(false);
    expect(await asks(copy(), async () => ({ code: 128, stdout: "", stderr: "" }))).toBe(false);
  });
});
