import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import lockfile from "proper-lockfile";
import { expect, it } from "vitest";
import { replaceNudgeBudget } from "./codex-nudge-store.js";
import { SdkSessionsStore } from "./sdk-sessions-store.js";

// @covers FR-01.74/AC04
it("two store instances cannot reserve the same final reminder", async () => {
  const dir = fs.mkdtempSync(join(tmpdir(), "codex-budget-"));
  try {
    const file = join(dir, "sdk-sessions.json");
    const last = { sent: 1, lastSentAt: 100 };
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 4, sessions: { task: {
      taskId: "task", sessionUuid: "session", cwd: dir, pluginDirs: [], state: "active",
      runtime: "codex", projectId: "project", title: "Task", createdAt: "2026-12-10T00:00:00Z",
      codexNudgeBudget: last,
    } } }));
    const deps = {
      readFile: (path: string, encoding: string) => fsp.readFile(path, encoding as BufferEncoding),
      writeFile: (path: string, data: string) => fsp.writeFile(path, data),
      existsSync: fs.existsSync, mkdirSync: fs.mkdirSync, rename: fsp.rename,
      ensureFile: (path: string) => { if (!fs.existsSync(path)) fs.writeFileSync(path, ""); },
      lock: (path: string) => lockfile.lock(path, { retries: { retries: 3, minTimeout: 20 } }),
    };
    const a = new SdkSessionsStore(file, deps);
    const b = new SdkSessionsStore(file, deps);
    await Promise.all([a.load(), b.load()]);
    const results = await Promise.all([
      replaceNudgeBudget(a, "task", last, { sent: 2, lastSentAt: 200 }),
      replaceNudgeBudget(b, "task", last, { sent: 2, lastSentAt: 201 }),
    ]);
    expect(results.sort()).toEqual([false, true]);
    const current = new SdkSessionsStore(file, deps);
    await current.load();
    const exhausted = current.get("task")?.codexNudgeBudget;
    expect(exhausted?.sent).toBe(2);
    current.patch("task", { state: "draft" });
    await current.persist();
    expect(await replaceNudgeBudget(current, "task", exhausted, undefined)).toBe(true);
    const afterInput = new SdkSessionsStore(file, deps);
    await afterInput.load();
    expect(afterInput.get("task")?.codexNudgeBudget).toBeUndefined();
    expect(await replaceNudgeBudget(afterInput, "task", undefined, last)).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
