import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "./cli-child-spawn.js";
import { createSwStatusReader, type SwRun } from "./sw-status-reader.js";
import { parseSwStartRequest, runSwLoop, startSwChange, swChangeId, swIntent, swStartPreview, SwRunFailed, SwStartUnknown } from "./sw-start.js";
import type { SwStartRun } from "./sw-runner.js";
import { swTurnGrants } from "./sw-turn-grants.js";

const request = { title: "Ein Knopf für Öl", description: "", client: "codex", mode: "guided" } as const;
// `sw start`, then git listing the worktree of the new branch.
const listed = "worktree /p/.worktrees/a\nbranch refs/heads/change/a\n";
const printed: CliChildSpawnFn = vi.fn(async (command) => ({ code: 0, stdout: command === "git" ? listed : "{}", stderr: "" }));

describe("a new 2.0 change", () => {
  // @covers FR-01.01
  it("derives a record id the command accepts from the title", () => {
    expect(swChangeId("Ein Knopf für Öl!")).toBe("ein-knopf-fur-ol");
    expect(swChangeId("--flag")).toBe("flag");
    expect(swChangeId("!!!")).toBe("");
    expect(swChangeId(`${"a".repeat(59)} b`)).toBe("a".repeat(59));
  });

  // @covers FR-01.01
  it("refuses a request without a title, client or mode", () => {
    expect(parseSwStartRequest({ ...request, description: undefined })).toEqual(request);
    for (const bad of [{ title: " " }, { client: "gpt" }, { mode: "auto" }, { title: "a".repeat(9000) }]) {
      expect(parseSwStartRequest({ ...request, ...bad })).toBeNull();
    }
    expect(swIntent({ ...request, title: "-x", description: "more" })).toBe("-x\n\nmore");
  });

  // @covers FR-01.01
  it("runs sw start in the project and sw loop in the new worktree", async () => {
    const startRun = vi.fn(async () => ({ error: null }));
    await startSwChange("/p", "/data/p1", "a", request, { spawn: printed, startRun, now: () => 0 });
    expect(vi.mocked(printed).mock.calls[0][1]).toEqual(["-m", "sw", "--mode", "guided", "--client", "codex", "start", "a", "--", request.title]);
    expect(vi.mocked(printed).mock.calls[0][2]).toMatchObject({ cwd: "/p" });
    expect(startRun.mock.calls[0]).toEqual([
      expect.objectContaining({ worktree: "/p/.worktrees/a", args: ["-m", "sw", "loop", "a"], folder: expect.stringContaining("1970-01-01T00-00-00-000Z") }),
    ]);
  });

  // @covers FR-01.01
  it("starts no run when sw refuses, and tells a run that stopped apart", async () => {
    const startRun = vi.fn(async () => ({ error: "no model" }));
    const refused: CliChildSpawnFn = async () => ({ code: 2, stdout: '{"step":"stop","reason":"Change ID already exists: a"}', stderr: "" });
    await expect(startSwChange("/p", "/d", "a", request, { spawn: refused, startRun })).rejects.toThrow("Change ID already exists: a");
    expect(startRun).not.toHaveBeenCalled();
    await expect(startSwChange("/p", "/d", "a", request, { spawn: printed, startRun })).rejects.toBeInstanceOf(SwRunFailed);
  });
});

describe("a start that was cut off or left no working copy", () => {
  // @covers FR-01.01
  it("is an unknown outcome on a timeout, not a refusal", async () => {
    const startRun = vi.fn(async () => ({ error: null }));
    const slow: CliChildSpawnFn = async () => ({ code: null, stdout: "", stderr: "", spawnError: "timeout" });
    const started = startSwChange("/p", "/d", "a", request, { spawn: slow, startRun });
    await expect(started).rejects.toBeInstanceOf(SwStartUnknown);
    await expect(startSwChange("/p", "/d", "a", request, { spawn: slow, startRun })).rejects.toThrow("It is not known what was recorded");
    expect(startRun).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("says how to run the change when its run failed or its working copy is missing", async () => {
    const startRun = vi.fn(async () => ({ error: null }));
    const none: CliChildSpawnFn = async () => ({ code: 0, stdout: "", stderr: "" });
    await expect(startSwChange("/p", "/d", "a", request, { spawn: none, startRun })).rejects.toThrow("python -m sw loop a");
    expect(startRun).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("names no terminal command where the run was tried and the page offers Resume", async () => {
    const startRun = vi.fn(async () => ({ error: "no model" }));
    const found: CliChildSpawnFn = async (command) => ({ code: 0, stdout: command === "git" ? listed : "{}", stderr: "" });
    await expect(startSwChange("/p", "/d", "a", request, { spawn: found, startRun })).rejects.toThrow(/its run stopped at once: no model$/);
  });
});

describe("a 2.0 change started as a bug fix", () => {
  const core = () => vi.fn<CliChildSpawnFn>(async (command) => ({ code: 0, stdout: command === "git" ? listed : "{}", stderr: "" }));
  const holding = (run: SwRun) => createSwStatusReader({ run });
  const lists = (capabilities?: string[]) => holding(async () => JSON.stringify({ schema_version: 1, changes: [], capabilities }));
  const startRun = async () => ({ error: null });
  const fix = { ...request, fix: true };

  // @covers FR-01.01
  it("passes --fix to sw start where the project's status lists start-fix, and asks nothing else of sw", async () => {
    expect(parseSwStartRequest({ ...request, fix: false })).toEqual(request);
    expect(parseSwStartRequest({ ...request, fix: true })).toEqual(fix);
    expect(parseSwStartRequest({ ...request, fix: "yes" })).toBeNull();
    expect(swStartPreview({ ...fix, title: "a" })).toContain("start --fix a --");
    expect(swStartPreview({ ...request, title: "a" })).not.toContain("--fix");
    const spawn = core();
    await startSwChange("/p", "/d", "a", fix, { spawn, startRun, statusReader: lists(["start-fix"]) });
    expect(spawn.mock.calls[0][1]).toEqual(["-m", "sw", "--mode", "guided", "--client", "codex", "start", "--fix", "a", "--", request.title]);
    expect(spawn.mock.calls.some(([, args]) => args.includes("status"))).toBe(false);
  });

  // @covers FR-01.01
  it.each([
    ["the field is absent", lists(), 'does not support "Bug fix".'],
    ["the identifier is absent", lists(["runner-outcome-models"]), 'does not support "Bug fix".'],
    ["the status cannot be read", holding(async () => { throw new Error("sw answered nothing"); }), 'could not be read, so "Bug fix" is not confirmed. sw answered nothing'],
  ])("starts nothing where %s", async (_what, statusReader, said) => {
    const spawn = core();
    await expect(startSwChange("/p", "/d", "a", fix, { spawn, startRun, statusReader })).rejects.toThrow(said);
    expect(spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("reads no status for an ordinary change", async () => {
    const run = vi.fn<SwRun>(async () => "{}");
    await startSwChange("/p", "/d", "a", request, { spawn: core(), startRun, statusReader: holding(run) });
    expect(run).not.toHaveBeenCalled();
  });
});

describe("the turn port secret of a loop", () => {
  // @covers FR-01.86
  it("is handed to the loop of a Claude change and to no other", async () => {
    swTurnGrants.configure("http://127.0.0.1:1");
    const envOf = async (client: string | null) => {
      const startRun = vi.fn<SwStartRun>(async () => ({ error: null }));
      await runSwLoop("/p/.worktrees/a", "/d/p1/a", "a", { client, mode: "guided" }, { startRun });
      return startRun.mock.calls[0][0].env;
    };
    expect(await envOf("claude")).toMatchObject({ SHIPWRIGHT_TURN_CHANGE: "a", SHIPWRIGHT_TURN_SECRET: expect.any(String) });
    expect(await envOf("codex")).toBeUndefined();
    expect(await envOf(null)).toBeUndefined();
  });
});
