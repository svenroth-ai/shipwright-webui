/*
 * launch-mark.test.ts — the chat engine's launch mark and the launch route's are
 * the same row change, against a real store (FR-01.86, E-3).
 */
import { describe, expect, it } from "vitest";

import { SdkSessionsStore, type SdkSessionsStoreDeps } from "../../core/sdk-sessions-store.js";
import { applyLegacyFallbackBranch } from "./legacy-fallback-branch.js";
import { launchMarkPatch, markTaskLaunched } from "./launch-mark.js";

function memDeps(): SdkSessionsStoreDeps {
  const files = new Map<string, string>();
  const existing = new Set<string>();
  return {
    readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return files.get(p)!; },
    writeFile: async (p, d) => { files.set(p, d); existing.add(p); },
    existsSync: (p) => existing.has(p),
    mkdirSync: (p) => { existing.add(p); },
    ensureFile: (p) => { if (!files.has(p)) files.set(p, ""); existing.add(p); },
  };
}
async function store() {
  const s = new SdkSessionsStore("/store/sdk-sessions.json", memDeps());
  await s.load();
  const t = s.create({ title: "T", cwd: "/c", projectId: "p" });
  return { s, id: t.taskId };
}
const rowOf = (s: SdkSessionsStore, id: string) => ({ ...s.get(id)!, launchedAt: typeof s.get(id)!.launchedAt });

describe("one launch mark (E-3)", () => {
  it("the chat's mark and the launch route's patch leave the same row in a real store", async () => { // @covers FR-01.86
    const a = await store();
    const b = await store();
    await markTaskLaunched(a.s, a.id);
    const { taskUpdate } = applyLegacyFallbackBranch({ task: b.s.get(b.id)!, parsed: { resume: false } as never, jsonlObserved: false });
    b.s.patch(b.id, taskUpdate);
    await b.s.persist();
    const norm = (x: ReturnType<typeof rowOf>) => ({ ...x, taskId: "x", sessionUuid: "x", createdAt: "x", updatedAt: "x" });
    expect(a.s.get(a.id)?.state).toBe("awaiting_external_start");
    expect(norm(rowOf(a.s, a.id))).toEqual(norm(rowOf(b.s, b.id)));
  });

  it("only a draft is marked, and a persist failure rejects", async () => { // @covers FR-01.86
    const { s, id } = await store();
    s.patch(id, { state: "in_progress" } as never);
    await markTaskLaunched(s, id);
    expect(s.get(id)?.state).toBe("in_progress");
    expect(launchMarkPatch(new Date(0)).launchedAt).toBe("1970-01-01T00:00:00.000Z");
    const failing = { get: () => ({ state: "draft" }), patch: () => undefined, persist: async () => { throw new Error("EACCES"); } } as never;
    await expect(markTaskLaunched(failing, "t")).rejects.toThrow("EACCES");
  });
});
