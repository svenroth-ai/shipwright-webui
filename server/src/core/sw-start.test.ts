import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "./cli-child-spawn.js";
import { parseSwStartRequest, startSwChange, swChangeId, swIntent, SwRunFailed } from "./sw-start.js";

const request = { title: "Ein Knopf für Öl", description: "", client: "codex", mode: "guided" } as const;
const printed: CliChildSpawnFn = vi.fn(async () => ({ code: 0, stdout: '{"worktree": "/p/.worktrees/a"}\n', stderr: "" }));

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
    expect(swIntent({ ...request, title: "-x", description: "more" })).toBe("x\n\nmore");
  });

  // @covers FR-01.01
  it("runs sw start in the project and sw loop in the new worktree", async () => {
    const startRun = vi.fn(async () => ({ error: null }));
    await startSwChange("/p", "/data/p1", "a", request, { spawn: printed, startRun, now: () => 0 });
    expect(vi.mocked(printed).mock.calls[0][1]).toEqual(["-m", "sw", "--mode", "guided", "--client", "codex", "start", "a", request.title]);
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
