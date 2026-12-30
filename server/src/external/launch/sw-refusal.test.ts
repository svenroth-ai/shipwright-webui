/* A Shipwright 2.0 project never gets the 1.0 iterate through the launch route. */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { createLaunchRouter } from "./routes.js";

const task = { taskId: "t1", projectId: "p1", state: "draft", actionId: "new-iterate", cwd: "/p", title: "x" };

function app(shipwrightVersion: "1.0" | "2.0") {
  const store = { get: () => task, refreshRowFromDisk: async () => task, list: () => [task] };
  return new Hono().route(
    "/",
    createLaunchRouter({
      store: store as never,
      ptyManager: { get: () => undefined },
      getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion } }) as never,
      runConfigReader: async () => ({ status: "missing" }) as never,
    }),
  );
}

describe("launching the iterate action", () => {
  // @covers FR-01.01
  it("is refused for a 2.0 project", async () => {
    const res = await app("2.0").request("/api/external/tasks/t1/launch", { method: "POST", body: "{}" });
    expect([res.status, ((await res.json()) as { code?: string }).code]).toEqual([409, "shipwright_2_project"]);
  });
});
