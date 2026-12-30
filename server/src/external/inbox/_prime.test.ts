import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { inMemoryDeps, STORE_PATH } from "../_lead-fields-tag-filter-harness.js";
import { clearInboxDeriveCache, inboxDeriveCache } from "./_cache.js";
import { createInboxRouter } from "./routes.js";

describe("inbox priming", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  it("fills the inbox cache from the open transcripts before any request, which then walks nothing", async () => {
    clearInboxDeriveCache();
    const root = mkdtempSync(path.join(os.tmpdir(), "prime-"));
    dirs.push(root);
    const store = new SdkSessionsStore(STORE_PATH, inMemoryDeps());
    await store.load();
    const task = store.create({ title: "t", cwd: "/x", pluginDirs: [] });
    store.patch(task.taskId, { state: "active" });
    mkdirSync(path.join(root, "c"));
    const line = { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "tu-1", name: "AskUserQuestion", input: {} }] } };
    writeFileSync(path.join(root, "c", `${task.sessionUuid}.jsonl`), `${JSON.stringify(line)}\n`);
    const watcher = new SessionWatcher({ projectsDir: root });
    const walk = vi.spyOn(watcher, "findManyByUuid");

    const app = createInboxRouter({ store, watcher, ptyManager: { get: () => undefined }, primeOnStart: true });
    await vi.waitFor(() => expect(inboxDeriveCache.get(task.sessionUuid)?.pendingIds).toEqual(["tu-1"]));
    const body = await (await app.request("/api/external/inbox")).json();
    expect(body.items.map((i: { toolUseId?: string }) => i.toolUseId)).toEqual(["tu-1"]);
    expect(walk).toHaveBeenCalledTimes(1);
  });
});
