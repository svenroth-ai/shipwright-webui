/*
 * FR-01.86 unit 4 - the stored per-task `view` field: kept when "terminal", soft-dropped otherwise, never synthesized.
 */
import { describe, expect, it } from "vitest";

import { readTaskView } from "./task-view-field.js";
import { SdkSessionsStore, type SdkSessionsStoreDeps } from "./sdk-sessions-store.js";

const PATH = "/store/sdk-sessions.json";

function depsWith(raw: string): SdkSessionsStoreDeps & { files: Map<string, string> } {
  const files = new Map<string, string>([[PATH, raw]]);
  return {
    files,
    readFile: async (p) => files.get(p) ?? "",
    writeFile: async (p, d) => void files.set(p, d),
    existsSync: (p) => files.has(p),
    mkdirSync: () => undefined,
    ensureFile: () => undefined,
  };
}

const row = (extra: Record<string, unknown>) => ({
  taskId: "t1", sessionUuid: "u1", cwd: "/tmp", pluginDirs: [], projectId: "p1", state: "draft", title: "t", createdAt: "2026-12-20T00:00:00Z",
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 }, ...extra,
});

describe("task view field", () => {
  // @covers FR-01.86
  it("reads only the literal terminal", () => {
    expect(readTaskView({ view: "terminal" })).toEqual({ view: "terminal" });
    for (const bad of ["chat", "", 1, null, undefined, {}]) expect(readTaskView({ view: bad })).toEqual({});
  });

  // @covers FR-01.86
  it("the loader keeps view terminal, drops anything else, and never synthesizes it", async () => {
    const mk = (extra: Record<string, unknown>) => JSON.stringify({ schemaVersion: 4, sessions: { t1: row(extra) } });
    const a = new SdkSessionsStore(PATH, depsWith(mk({ view: "terminal" })));
    await a.load();
    expect(a.get("t1")?.view).toBe("terminal");
    const b = new SdkSessionsStore(PATH, depsWith(mk({ view: "chat" })));
    await b.load();
    expect("view" in (b.get("t1") ?? {})).toBe(false);
    const c = new SdkSessionsStore(PATH, depsWith(mk({})));
    await c.load();
    expect("view" in (c.get("t1") ?? {})).toBe(false);
  });

  // @covers FR-01.86
  it("persists view terminal and a cleared field is removed from disk (3-way merge)", async () => {
    const d = depsWith(JSON.stringify({ schemaVersion: 4, sessions: { t1: row({}) } }));
    const store = new SdkSessionsStore(PATH, d);
    await store.load();
    store.patch("t1", { view: "terminal" });
    await store.persist();
    expect(JSON.parse(d.files.get(PATH)!).sessions.t1.view).toBe("terminal");
    store.patch("t1", { view: undefined });
    await store.persist();
    expect("view" in JSON.parse(d.files.get(PATH)!).sessions.t1).toBe(false);
  });
});
