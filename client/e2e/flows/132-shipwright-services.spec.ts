/*
 * 132-shipwright-services.spec.ts — 1.0 files left in a project that was set to
 * Shipwright 2.0 are not shown (FR-01.01). Real browser and server.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

test.describe("1.0 services by Shipwright version", () => {
  let repo = "";
  let projectId = "";

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-services-");
    mkdirSync(path.join(repo, ".shipwright"), { recursive: true });
    const row = {
      event: "append", id: "trg-0000e2e1", ts: "2026-06-01T08:00:00Z", originalTs: "2026-06-01T08:00:00Z",
      source: "drift", severity: "medium", kind: "bug", title: "Left over from 1.0", detail: "old row",
    };
    writeFileSync(path.join(repo, ".shipwright", "triage.jsonl"), `${JSON.stringify(row)}\n`);
    const res = await request.post("/api/projects", { data: { name: "Services Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  // @covers FR-01.01
  test("shows the old triage row for 1.0 and the empty state for 2.0", async ({ page, request }) => {
    await page.goto(`/triage?projectId=${projectId}`);
    await expect(page.getByText("Left over from 1.0").first()).toBeVisible();

    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
    await page.reload();
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await expect(page.getByText("Left over from 1.0")).toHaveCount(0);

    const list = await request.get(`/api/triage/${projectId}`);
    expect(await list.json()).toEqual({ items: [] });
    const compliance = await request.get(`/api/external/projects/${projectId}/compliance`);
    expect(await compliance.json()).toEqual({ status: "missing" });
    await page.screenshot({ path: "../.shipwright/runtime/triage-2.png" });
  });
});
