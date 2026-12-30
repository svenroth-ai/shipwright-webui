/* A Shipwright 2.0 project never gets the 1.0 iterate through the launch route. */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { createLaunchRouter } from "./routes.js";

const task = { taskId: "t1", projectId: "p1", state: "draft", actionId: "new-iterate", cwd: "/p", title: "x" };

function app(shipwrightVersion: "1.0" | "2.0", seen: Partial<{ firstJsonlObservedAt: string }> = {}) {
  const row = { ...task, ...seen };
  const store = { get: () => row, refreshRowFromDisk: async () => row, list: () => [row] };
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

const code = async (a: ReturnType<typeof app>, body: unknown) => {
  const res = await a.request("/api/external/tasks/t1/launch", { method: "POST", body: JSON.stringify(body) });
  return ((await res.json().catch(() => ({}))) as { code?: string }).code;
};

describe("resume and 1.0", () => {
  // @covers FR-01.01
  it("refuses a resume of a session that never appeared, which would be a fresh start", async () => {
    expect(await code(app("2.0"), { resume: true })).toBe("shipwright_2_project");
  });

  // @covers FR-01.01
  it("leaves the resume of an existing session and a 1.0 project alone", async () => {
    expect(await code(app("2.0", { firstJsonlObservedAt: "2026-01-01T00:00:00Z" }), { resume: true })).not.toBe("shipwright_2_project");
    expect(await code(app("1.0"), {})).not.toBe("shipwright_2_project");
    expect(await code(app("1.0"), { resume: true })).not.toBe("shipwright_2_project");
  });
});

describe("every 1.0 launch in a 2.0 project", () => {
  const launch = async (version: "1.0" | "2.0", over: Record<string, unknown>, body: unknown = {}) => {
    const row = { ...task, actionId: undefined, ...over };
    const store = { get: () => row, refreshRowFromDisk: async () => row, list: () => [row] };
    const router = createLaunchRouter({
      store: store as never,
      ptyManager: { get: () => undefined },
      getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: version } }) as never,
      runConfigReader: async () => ({ status: "missing" }) as never,
    });
    return code(new Hono().route("/", router), body);
  };

  // @covers FR-01.01
  it("is refused for any action and phase", async () => {
    const asks: Array<[Record<string, unknown>, unknown]> = [
      [{ actionId: "new-task", phase: "security" }, {}],
      [{ actionId: "new-pipeline" }, {}],
      [{ actionId: "my-custom-action" }, {}],
      [{}, { phase: "build" }],
      [{}, { campaignSlug: "x" }],
      [{ actionId: "new-plain" }, { masterRun: true }],
    ];
    for (const [over, body] of asks) expect(await launch("2.0", over, body)).toBe("shipwright_2_project");
  });

  // @covers FR-01.01
  it("leaves plain sessions and 1.0 projects alone", async () => {
    expect(await launch("2.0", { actionId: "new-plain" })).not.toBe("shipwright_2_project");
    expect(await launch("2.0", {})).not.toBe("shipwright_2_project");
    expect(await launch("1.0", { actionId: "new-task", phase: "security" })).not.toBe("shipwright_2_project");
  });
});
