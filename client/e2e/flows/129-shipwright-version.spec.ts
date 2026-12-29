/*
 * 129-shipwright-version.spec.ts — the per-project choice between Shipwright 1.0
 * and 2.0 in Project Settings (FR-01.03). Real browser, real server: the choice
 * is stored, shown again, and a 2.0 project without `sw.py` says so.
 */
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

test.describe("Shipwright version per project", () => {
  let repo = "";
  let projectId = "";

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-version-");
    const res = await request.post("/api/projects", { data: { name: "Version Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  // @covers FR-01.03/AC05
  // @covers FR-01.03/AC07
  test("a project starts on 1.0; 2.0 is saved and warns only while sw.py is missing", async ({ page, request }) => {
    const stored = async () =>
      (
        (await (await request.get(`/api/projects/${projectId}`)).json()) as {
          data: { settings?: { shipwrightVersion?: string } };
        }
      ).data.settings?.shipwrightVersion;

    await page.goto("/projects");
    await page.getByTestId(`projects-settings-${projectId}`).click();
    await expect(page.getByTestId("project-settings-version-1")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("project-settings-save").click();
    await expect(page.getByTestId("project-settings-dialog")).toBeHidden();
    expect(await stored()).toBeUndefined();

    await page.getByTestId(`projects-settings-${projectId}`).click();
    await page.getByTestId("project-settings-version-2").click();
    await expect(page.getByTestId("project-settings-version-missing")).toContainText("there is no sw.py");
    await page.getByTestId("project-settings-save").click();
    await expect(page.getByTestId("project-settings-dialog")).toBeHidden();
    await expect.poll(stored).toBe("2.0");

    // No reload: reopening the dialog has to ask the server again.
    await fs.writeFile(path.join(repo, "sw.py"), "");
    const answered = page.waitForResponse((r) => r.url().endsWith("/data-status"));
    await page.getByTestId(`projects-settings-${projectId}`).click();
    expect(((await (await answered).json()) as { data: { swEntryPresent: boolean } }).data.swEntryPresent).toBe(true);
    await expect(page.getByTestId("project-settings-version-2")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("project-settings-version-missing")).toHaveCount(0);
  });
});
