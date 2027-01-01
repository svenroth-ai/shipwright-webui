/* "Read again" of a 2.0 change (FR-01.01): one `sw status`, nothing written. Invented values only. */
import { describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "../../core/cli-child-spawn.js";
import { createSwStartRouter } from "./routes.js";

const project = { id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" as const } };
const answer = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });
const change = { schema_version: 1, id: "a-button", intent: "A button", next_step: "plan", reason: null, stop: null, open_decisions: [], delivery: null, unavailable: null };

describe("POST .../sw-changes/:changeId/read", () => {
  const read = (app: ReturnType<typeof createSwStartRouter>, id = "p1") =>
    app.request(`/api/external/projects/${id}/sw-changes/a-button/read`, { method: "POST" });
  const router = (spawn: CliChildSpawnFn, replace = vi.fn(), add = vi.fn()) =>
    createSwStartRouter({ operatorGuard: (_c, next) => next(), getProjectById: (id) => (id === "p1" ? (project as never) : ({ id, path: "/o" } as never)),
      spawn, adder: { add }, changes: { expire: () => {}, replace }, dataDir: "/data", hasEntry: () => true });

  // @covers FR-01.01
  it("reads the change once with sw status and shows what it said", async () => {
    const spawn = vi.fn<CliChildSpawnFn>(async () => answer(JSON.stringify(change)));
    const replace = vi.fn();
    const add = vi.fn();
    const res = await read(router(spawn, replace, add));
    expect(res.status).toBe(200);
    expect(spawn.mock.calls.map((call) => call[1])).toEqual([["-m", "sw", "status", "a-button", "--json"]]);
    expect(replace).toHaveBeenCalledWith("/p", expect.objectContaining({ id: "a-button" }));
    expect(add).toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("says why a read failed and keeps what was held; nothing runs for a 1.0 project", async () => {
    const spawn = vi.fn<CliChildSpawnFn>(async () => answer('{"step":"stop","reason":"GitHub cannot be read"}', 2));
    const replace = vi.fn();
    const res = await read(router(spawn, replace));
    expect([res.status, await res.json()]).toEqual([409, { error: "GitHub cannot be read" }]);
    expect(replace).not.toHaveBeenCalled();
    spawn.mockClear();
    expect((await read(router(spawn), "old")).status).toBe(404);
    expect(spawn).not.toHaveBeenCalled();
  });
});
