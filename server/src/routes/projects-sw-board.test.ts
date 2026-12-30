/* The board fields kept for a 2.0 project's changes go when the project leaves 2.0 and when it is deleted. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getSharedSwBoardStore } from "../core/sw-board-store.js";
import type { Project } from "../types/project.js";
import { createProjectRoutes } from "./projects.js";

let dir: string;
let before: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "sw-board-routes-"));
  before = process.env.SHIPWRIGHT_DATA_DIR;
  process.env.SHIPWRIGHT_DATA_DIR = dir;
});
afterEach(() => {
  if (before === undefined) delete process.env.SHIPWRIGHT_DATA_DIR;
  else process.env.SHIPWRIGHT_DATA_DIR = before;
  rmSync(dir, { recursive: true, force: true });
});

async function setup(others: object[] = []) {
  const folder = path.join(dir, "repo");
  let project = { id: "p1", name: "p", path: folder, settings: { shipwrightVersion: "2.0" } } as unknown as Project;
  const manager = {
    getById: () => project,
    getAll: () => [project, ...others] as Project[],
    update: (_id: string, patch: Partial<Project>) => (project = { ...project, ...patch }),
    delete: () => {
      project = { ...project, id: "gone", path: "" };
    },
  };
  const app = createProjectRoutes(manager as never, undefined, undefined, { prime: vi.fn(), forget: vi.fn() } as never);
  await getSharedSwBoardStore().save(folder, "a-button", { priority: "P1" });
  const kept = () => getSharedSwBoardStore().load(folder);
  return { app, folder, kept };
}
const leave = { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: { shipwrightVersion: "1.0" } }) };

describe("the kept board fields and the project's life", () => {
  // @covers FR-01.01
  it.each([["leaves 2.0", leave], ["is deleted", { method: "DELETE" }]])("are dropped when the project %s", async (_what, request) => {
    const { app, kept } = await setup();
    expect(kept()).toEqual({ "a-button": { priority: "P1" } });
    expect((await app.request("/api/projects/p1", request)).status).toBe(200);
    await vi.waitFor(() => expect(kept()).toEqual({}));
  });

  // @covers FR-01.01
  it("stay while another 2.0 project names the same folder", async () => {
    const folder = path.join(dir, "repo");
    const { app, kept } = await setup([{ id: "p2", path: folder, settings: { shipwrightVersion: "2.0" } }]);
    expect((await app.request("/api/projects/p1", leave)).status).toBe(200);
    await getSharedSwBoardStore().save(folder, "b", { priority: "P2" }); // behind the queue of any removal
    expect(kept()).toMatchObject({ "a-button": { priority: "P1" } });
  });
});
