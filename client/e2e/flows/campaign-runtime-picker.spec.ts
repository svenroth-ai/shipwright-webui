import { openCampaign } from "../helpers/lane-strip";
import { seedCampaigns } from "../helpers/campaign-fixture";
import { cleanupProject, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { test, expect } from "@playwright/test";

/**
 * Campaign launch runtime picker — F0.5 web-surface E2E
 * (iterate-2026-12-03-campaign-runtime-select).
 *
 * The Claude/Codex choice appears in the campaign launch dialog ONLY when the
 * Codex mode is Codextender and both runtimes are enabled; pure ("light")
 * Codex keeps no picker. `/api/settings` is stubbed at the network edge so the
 * isolated stack's real settings file is never touched; the create-task POST
 * is observed to prove the chosen runtime is what the server is asked for.
 */

const SLUG = "2026-12-03-runtime-picker-demo";

test.describe("Campaign launch dialog — runtime picker", () => {
  let project: SeededProject;

  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "campaign-runtime-picker" });
    seedCampaigns(project.path, [
      {
        slug: SLUG,
        status: "active",
        subIterates: [
          { id: "B0", slug: "alpha", status: "complete" },
          { id: "B1", slug: "beta", status: "pending" },
        ],
      },
    ]);
    await setActiveProject(page, project.projectId);
  });

  test.afterEach(async ({ request }) => {
    await cleanupProject(request, project);
  });

  async function stubSettings(page: import("@playwright/test").Page, patch: Record<string, unknown>) {
    await page.route(/\/api\/settings(\?.*)?$/, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const res = await route.fetch();
      const body = (await res.json()) as { data?: Record<string, unknown> };
      await route.fulfill({ status: 200, json: { ...body, data: { ...body.data, ...patch } } });
    });
  }

  async function openDialog(page: import("@playwright/test").Page) {
    await page.goto("/");
    await expect(page.getByTestId("task-board-campaigns-lane")).toBeVisible({ timeout: 15000 });
    await openCampaign(page, SLUG);
    await page.getByTestId(`campaign-autonomous-launch-${SLUG}`).click();
    await expect(page.getByTestId(`campaign-autonomous-dialog-${SLUG}`)).toBeVisible();
  }

  // @covers FR-01.33
  test("light (pure Codex) mode: no runtime picker in the dialog", async ({ page }) => {
    await stubSettings(page, { codexIntegrationMode: "light", codexAvailability: "both" });
    await openDialog(page);
    await expect(page.getByTestId(`campaign-autonomous-runtime-${SLUG}`)).toHaveCount(0);
  });

  // @covers FR-01.33
  test("codextender + both runtimes: picker shown and Codex is sent on create", async ({ page }) => {
    await stubSettings(page, {
      codexIntegrationMode: "codextender",
      codexAvailability: "both",
      runtimeDefault: "claude",
    });
    await openDialog(page);
    await expect(page.getByTestId(`campaign-autonomous-runtime-${SLUG}`)).toBeVisible();
    await page.getByTestId("runtime-codex").click();

    const createReq = page.waitForRequest(
      (r) => r.method() === "POST" && /\/api\/external\/tasks$/.test(new URL(r.url()).pathname),
    );
    await page.getByTestId(`campaign-autonomous-confirm-${SLUG}`).click();
    const body = (await createReq).postDataJSON() as { runtime?: string };
    expect(body.runtime).toBe("codex");
  });
});
