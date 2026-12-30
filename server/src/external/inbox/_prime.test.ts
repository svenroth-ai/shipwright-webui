import { describe, expect, it, vi } from "vitest";

import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../core/session-watcher.js";
import { inMemoryDeps, STORE_PATH } from "../_lead-fields-tag-filter-harness.js";
import { clearInboxDeriveCache, inboxDeriveCache } from "./_cache.js";
import { createInboxRouter } from "./routes.js";

describe("inbox priming", () => {
  it("reads the open transcripts after start; a request meanwhile waits for it instead of walking again", async () => {
    clearInboxDeriveCache();
    const store = new SdkSessionsStore(STORE_PATH, inMemoryDeps());
    await store.load();
    const task = store.create({ title: "t", cwd: "/x", pluginDirs: [] });
    store.patch(task.taskId, { state: "active" });
    const watcher = new SessionWatcher({ projectsDir: "/nowhere" });
    const walk = vi.spyOn(watcher, "findManyByUuid");
    const app = createInboxRouter({ store, watcher, ptyManager: { get: () => undefined }, primeOnStart: true });
    const res = await app.request("/api/external/inbox");
    expect(res.status).toBe(200);
    expect(walk).toHaveBeenCalledTimes(1);
    expect(inboxDeriveCache.size).toBe(0); // no file, nothing cached
  });
});
