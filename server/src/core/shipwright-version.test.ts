import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { hasSwEntry, hasValidVersionSetting, shipwrightVersionOf } from "./shipwright-version.js";
import { createProjectRoutes } from "../routes/projects.js";
import { ProjectManager } from "./project-manager.js";
import { errorHandler } from "../middleware/error-handler.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sw-version-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("Shipwright version of a project", () => {
  // @covers FR-01.03/AC05
  it("is 1.0 without a setting and 2.0 only when saved as 2.0", () => {
    expect(shipwrightVersionOf(undefined)).toBe("1.0");
    expect(shipwrightVersionOf({})).toBe("1.0");
    expect(shipwrightVersionOf({ shipwrightVersion: "1.0" })).toBe("1.0");
    expect(shipwrightVersionOf({ shipwrightVersion: "2.0" })).toBe("2.0");
  });

  // @covers FR-01.03/AC05
  it("accepts only the two known values in a request", () => {
    for (const ok of [undefined, {}, { color: "#fff" }, { shipwrightVersion: "1.0" }, { shipwrightVersion: "2.0" }]) {
      expect(hasValidVersionSetting(ok)).toBe(true);
    }
    for (const bad of ["3.0", 2, null, "", undefined]) {
      expect(hasValidVersionSetting({ shipwrightVersion: bad })).toBe(false);
    }
  });

  // @covers FR-01.03/AC07
  it("finds sw.py only as a file in the project root", () => {
    expect(hasSwEntry(dir)).toBe(false);
    expect(hasSwEntry("")).toBe(false);
    fs.mkdirSync(path.join(dir, "sw.py"));
    expect(hasSwEntry(dir)).toBe(false);
    fs.rmdirSync(path.join(dir, "sw.py"));
    fs.writeFileSync(path.join(dir, "sw.py"), "");
    expect(hasSwEntry(dir)).toBe(true);
  });
});

describe("project routes and the version setting", () => {
  function setup() {
    const manager = new ProjectManager(path.join(dir, "projects.json"), {
      readFile: async () => "[]",
      writeFile: async () => {},
      existsSync: (p) => fs.existsSync(p),
      mkdirSync: () => {},
      readdirSync: () => [],
    });
    const app = new Hono();
    app.onError(errorHandler);
    app.route("/", createProjectRoutes(manager));
    return { app, manager };
  }
  const send = (app: Hono, url: string, method: string, body: unknown) =>
    app.request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  // @covers FR-01.03/AC05
  it("stores the choice, keeps other settings, and refuses other values", async () => {
    const { app, manager } = setup();
    const created = await send(app, "/api/projects", "POST", { name: "P", path: dir, profile: "custom", settings: { color: "#111111" } });
    const id = ((await created.json()) as { data: { id: string } }).data.id;
    expect(manager.getById(id)?.settings?.shipwrightVersion).toBeUndefined();

    const bad = await send(app, `/api/projects/${id}`, "PATCH", { settings: { shipwrightVersion: "3.0" } });
    expect(bad.status).toBe(400);
    expect(manager.getById(id)?.settings?.shipwrightVersion).toBeUndefined();

    const ok = await send(app, `/api/projects/${id}`, "PATCH", { settings: { shipwrightVersion: "2.0" } });
    expect(ok.status).toBe(200);
    expect(manager.getById(id)?.settings).toEqual({ color: "#111111", shipwrightVersion: "2.0" });

    const status = await app.request(`/api/projects/${id}/data-status`);
    expect(((await status.json()) as { data: { swEntryPresent: boolean } }).data.swEntryPresent).toBe(false);
  });

  // @covers FR-01.03/AC05
  it("refuses a new project with another value", async () => {
    const { app, manager } = setup();
    const res = await send(app, "/api/projects", "POST", { name: "P", path: dir, profile: "custom", settings: { shipwrightVersion: "9" } });
    expect(res.status).toBe(400);
    expect(manager.getAll()).toHaveLength(0);
  });
});
