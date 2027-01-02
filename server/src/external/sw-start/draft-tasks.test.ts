/* A saved 2.0 draft in the task store: what is kept, and that the 1.0 launch never starts it. */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";

import { inMemoryDeps, STORE_PATH } from "../_lead-fields-tag-filter-harness.js";
import { createExternalRoutes } from "../routes.js";
import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { SessionWatcher } from "../../core/session-watcher.js";

async function setup(version: "1.0" | "2.0", disk = inMemoryDeps()) {
  const store = new SdkSessionsStore(STORE_PATH, disk);
  await store.load();
  const project = { id: "p1", name: "p", path: "/p", settings: { shipwrightVersion: version } };
  const app = new Hono().route(
    "/",
    createExternalRoutes({
      store,
      watcher: new SessionWatcher({ projectsDir: "/fake/projects" }),
      ptyManager: { get: () => undefined },
      getProjectById: () => project as never,
      getKnownProjectIds: () => new Set(["p1"]),
    }),
  );
  const post = (url: string, body: unknown) =>
    app.request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const created = (await (
    await post("/api/external/tasks", { title: "t", projectId: "p1", actionId: "new-iterate", autonomy: "autonomous", complexityHint: "large" })
  ).json()) as { task: { taskId: string } };
  return { app, post, store, id: created.task.taskId };
}

describe("a saved draft", () => {
  // @covers FR-01.01
  it("keeps the chosen mode on 2.0 and no complexity; 1.0 is as before", async () => {
    const two = await setup("2.0");
    expect(two.store.get(two.id)).toMatchObject({ autonomy: "autonomous" });
    expect(two.store.get(two.id)?.complexityHint).toBeUndefined();
    const one = await setup("1.0");
    expect(one.store.get(one.id)?.autonomy).toBeUndefined();
    expect(one.store.get(one.id)?.complexityHint).toBe("large");
  });

  // @covers FR-01.01
  it("keeps \"Bug fix\" on 2.0 across a reload of the store; 1.0 takes no such field", async () => {
    for (const version of ["2.0", "1.0"] as const) {
      const { post, store } = await setup(version);
      const res = await post("/api/external/tasks", { title: "t", projectId: "p1", actionId: "new-iterate", swFix: true });
      const { task } = (await res.json()) as { task: { taskId: string } };
      expect(store.get(task.taskId)?.swFix).toBe(version === "2.0" ? true : undefined);
      await store.persist();
      await store.load();
      expect(store.get(task.taskId)?.swFix).toBe(version === "2.0" ? true : undefined);
    }
  });

  // @covers FR-01.01
  it("keeps the re-opened change from the create route across a new store, until it is dropped", async () => {
    const disk = inMemoryDeps();
    const { app, post, store } = await setup("2.0", disk);
    const res = await post("/api/external/tasks", { title: "t", projectId: "p1", actionId: "new-iterate", swReopens: "matrix" });
    const { task } = (await res.json()) as { task: { taskId: string } };
    const reread = async () => {
      const next = new SdkSessionsStore(STORE_PATH, disk);
      await next.load();
      return next.get(task.taskId)?.swReopens;
    };
    expect(await reread()).toBe("matrix");
    const patch = (swReopens: string) =>
      app.request(`/api/external/tasks/${task.taskId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ swReopens }) });
    expect((await patch("other")).status).toBe(400);
    expect(store.get(task.taskId)?.swReopens).toBe("matrix");
    expect((await patch("")).status).toBe(200);
    expect(await reread()).toBeUndefined();
  });

  // @covers FR-01.01
  it.each([{}, { dryRun: true }, { actionId: "new-plain" }, { resume: true }])(
    "is refused by the 1.0 launch (%j)",
    async (body) => {
      const { post, id, store } = await setup("2.0");
      const res = await post(`/api/external/tasks/${id}/launch`, body);
      expect([res.status, ((await res.json()) as { code?: string }).code]).toEqual([409, "shipwright_2_project"]);
      expect(store.get(id)?.state).toBe("draft");
    },
  );

  // @covers FR-01.01
  it("is not forked", async () => {
    const { post, id } = await setup("2.0");
    expect((await post(`/api/external/tasks/${id}/fork`, {})).status).toBe(409);
  });

  // @covers FR-01.01
  it("is edited and deleted like a 1.0 backlog task", async () => {
    const { app, id, store } = await setup("2.0");
    const patch = await app.request(`/api/external/tasks/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "new" }),
    });
    expect(patch.status).toBe(200);
    expect((await app.request(`/api/external/tasks/${id}`, { method: "DELETE" })).status).toBe(200);
    expect(store.get(id)).toBeUndefined();
  });
});
