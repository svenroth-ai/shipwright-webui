import { describe, it, expect, beforeEach } from "vitest";
import { SdkSessionsStore, type SdkSessionsStoreDeps } from "./sdk-sessions-store.js";

function inMemoryDeps(): SdkSessionsStoreDeps & { _files: Map<string, string> } {
  const files = new Map<string, string>();
  const existing = new Set<string>();
  return {
    _files: files,
    readFile: async (p) => {
      if (!files.has(p)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return files.get(p)!;
    },
    writeFile: async (p, data) => {
      files.set(p, data);
      existing.add(p);
    },
    existsSync: (p) => existing.has(p),
    mkdirSync: (p) => {
      existing.add(p);
    },
    ensureFile: (p) => {
      if (!files.has(p)) files.set(p, "");
      existing.add(p);
    },
  };
}

// @covers FR-01.30
describe("SdkSessionsStore: findByPromotedFromTriageId + create() promotedFromTriageId arg", () => {
  let store: SdkSessionsStore;

  beforeEach(async () => {
    const deps = inMemoryDeps();
    store = new SdkSessionsStore("/tmp/test/sdk-sessions.json", deps);
    await store.load();
  });

  it("create() accepts promotedFromTriageId and persists it on the in-memory record", () => {
    const task = store.create({
      title: "Promoted from triage",
      cwd: "/tmp/proj",
      projectId: "proj-1",
      promotedFromTriageId: "trg-aaaa1111",
    });
    expect(task.promotedFromTriageId).toBe("trg-aaaa1111");
  });

  it("findByPromotedFromTriageId returns the task with the matching back-ref", () => {
    const task = store.create({
      title: "Triage promoted",
      cwd: "/tmp/proj",
      projectId: "proj-1",
      promotedFromTriageId: "trg-bbbb2222",
    });
    const found = store.findByPromotedFromTriageId("proj-1", "trg-bbbb2222", "/tmp/proj");
    expect(found?.taskId).toBe(task.taskId);
  });

  it("findByPromotedFromTriageId returns undefined when no match", () => {
    store.create({
      title: "Other task",
      cwd: "/tmp/proj",
      projectId: "proj-1",
    });
    expect(store.findByPromotedFromTriageId("proj-1", "trg-no-match", "/tmp/proj")).toBeUndefined();
  });

  it("findByPromotedFromTriageId returns done-state tasks too (idempotent recovery)", () => {
    const task = store.create({
      title: "Old promoted task",
      cwd: "/tmp/proj",
      projectId: "proj-1",
      promotedFromTriageId: "trg-cccc3333",
    });
    // Simulate the task reaching done state
    store.patch(task.taskId, { state: "done" });
    const found = store.findByPromotedFromTriageId("proj-1", "trg-cccc3333", "/tmp/proj");
    expect(found?.taskId).toBe(task.taskId);
    expect(found?.state).toBe("done");
  });

  it("create() ignores promotedFromTriageId when not a string", () => {
    const task = store.create({
      title: "X",
      cwd: "/tmp/proj",
      projectId: "proj-1",
      promotedFromTriageId: 42 as unknown as string,
    });
    expect(task.promotedFromTriageId).toBeUndefined();
  });

  it("keeps the origin project after reassignment, persist and reload", async () => {
    const deps = inMemoryDeps();
    const writePath = "/tmp/test/sdk-sessions.json";
    const s1 = new SdkSessionsStore(writePath, deps);
    await s1.load();
    const task = s1.create({
      title: "Round-trip task",
      cwd: "/tmp/proj",
      projectId: "proj-1",
      promotedFromTriageId: "trg-roundtrip",
    });
    s1.patch(task.taskId, { projectId: "proj-2" });
    await s1.persist();

    const s2 = new SdkSessionsStore(writePath, deps);
    await s2.load();
    const reloaded = s2.get(task.taskId);
    expect(reloaded?.promotedFromTriageId).toBe("trg-roundtrip");
    expect(reloaded?.projectId).toBe("proj-2");
    expect(s2.findByPromotedFromTriageId("proj-1", "trg-roundtrip", "/tmp/proj-renamed")?.taskId).toBe(task.taskId);
    expect(s2.findByPromotedFromTriageId("proj-2", "trg-roundtrip", "/tmp/proj")).toBeUndefined();
  });

  it("uses the stored working directory, not the current assignment, for legacy promotions", async () => {
    const deps = inMemoryDeps();
    const writePath = "/tmp/test/legacy.json";
    await deps.writeFile(writePath, JSON.stringify({ schemaVersion: 4, sessions: { legacy: {
      taskId: "legacy", sessionUuid: "22222222-2222-4222-8222-222222222222", cwd: "/tmp/origin",
      title: "Legacy promotion", projectId: "proj-2", state: "draft",
      createdAt: "2026-06-01T00:00:00Z", promotedFromTriageId: "trg-aaaa1111",
    } } }));
    const legacyStore = new SdkSessionsStore(writePath, deps);
    await legacyStore.load();

    expect(legacyStore.findByPromotedFromTriageId("proj-1", "trg-aaaa1111", "/tmp/origin/")?.taskId).toBe("legacy");
    expect(legacyStore.findByPromotedFromTriageId("proj-2", "trg-aaaa1111", "/tmp/destination")).toBeUndefined();
  });
});
