/* The task list and campaign routes for a Shipwright 2.0 project. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerTasksListGet } from "../external/tasks/list-get.js";
import { applyCampaignBranch } from "../external/launch/campaign-branch.js";
import { createCampaignsRoutes } from "./campaigns.js";
import { STATUS } from "../core/sw-status.fixtures.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sw-board-"));
  fs.writeFileSync(path.join(dir, "sw.py"), "");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const reader = () => ({ read: vi.fn(() => ({ status: STATUS, error: null })) });
const projectOf = (version: "1.0" | "2.0") => ({ id: "p1", path: dir, settings: { shipwrightVersion: version } });

function taskApp(version: "1.0" | "2.0", swReader: ReturnType<typeof reader>) {
  const app = new Hono();
  registerTasksListGet(app, {
    store: { list: () => [], get: () => undefined } as never,
    watcher: { findManyByUuid: async () => new Map() } as never,
    ptyManager: { get: () => undefined },
    listProjects: () => [projectOf(version)],
    swReader,
  });
  return app;
}

function campaignApp(version: "1.0" | "2.0", swReader: ReturnType<typeof reader>) {
  return createCampaignsRoutes({
    getProjectById: () => projectOf(version),
    lock: async () => async () => {},
    dismissedStore: { listDismissed: () => new Set<string>(["first-campaign"]) } as never,
    swReader,
  });
}

const titles = async (app: Hono, url: string) =>
  ((await (await app.request(url)).json()) as { tasks: { taskId: string }[] }).tasks.map((t) => t.taskId);

describe("task list", () => {
  // @covers FR-01.01
  it("answers the cards only when the board asks for them", async () => {
    const swReader = reader();
    const app = taskApp("2.0", swReader);
    expect(await titles(app, "/api/external/tasks")).toEqual([]);
    expect(swReader.read).not.toHaveBeenCalled();
    expect(await titles(app, "/api/external/tasks?changes=only")).toContain("sw:p1:shipped");
    expect(await titles(app, "/api/external/tasks?changes=only&projectId=other")).toEqual([]);
  });

  // @covers FR-01.01
  it("runs nothing for a 1.0 project", async () => {
    const swReader = reader();
    expect(await titles(taskApp("1.0", swReader), "/api/external/tasks?changes=only")).toEqual([]);
    expect(swReader.read).not.toHaveBeenCalled();
  });
});

describe("campaign routes", () => {
  // @covers FR-01.33
  it("answers a 2.0 project from the status export, keeping dismissals", async () => {
    const res = await campaignApp("2.0", reader()).request("/api/campaigns/p1");
    const body = (await res.json()) as { campaigns: { slug: string; readOnly: boolean; dismissed: boolean }[] };
    expect(body.campaigns).toEqual([expect.objectContaining({ slug: "first-campaign", readOnly: true, dismissed: true })]);
  });

  // @covers FR-01.33
  it("starts and checks nothing for a 2.0 project", async () => {
    const app = campaignApp("2.0", reader());
    expect((await app.request("/api/campaigns/p1/x/start", { method: "POST" })).status).toBe(409);
    expect((await app.request("/api/campaigns/p1/x/readiness")).status).toBe(409);
  });

  // @covers FR-01.33
  it("reads files and runs nothing for a 1.0 project", async () => {
    const swReader = reader();
    const res = await campaignApp("1.0", swReader).request("/api/campaigns/p1");
    expect(await res.json()).toEqual({ campaigns: [] });
    expect(swReader.read).not.toHaveBeenCalled();
  });

  // @covers FR-01.33
  it("refuses to build a campaign launch for a 2.0 project", () => {
    const result = applyCampaignBranch({
      task: { projectId: "p1" } as never,
      parsed: { campaignSlug: "x" } as never,
      effectivelyFreshStart: true,
      getProjectById: () => ({ ...projectOf("2.0"), name: "p" }),
    });
    expect(result).toMatchObject({ status: 400, error: { error: "campaign_not_found" } });
  });
});
