import { expect, test } from "@playwright/test";
import { cleanupTaskCwd, seedTask, type SeededTask } from "../helpers/fixtures";
import { touchOf } from "../helpers/touch-area";

// Split out of mobile-work-mode.spec.ts (iterate-2026-08-13-mission-mobile-visual,
// bloat gate — the terminal work-mode scenario and this Mission-tabs scenario are
// independent concerns that happened to share a file).
test.describe("Mobile work mode — Mission tabs", () => {
  let task: SeededTask | undefined;
  test.afterEach(async ({ request }) => {
    await cleanupTaskCwd(request, task);
    task = undefined;
  });

  // @covers FR-01.66
  test("phone: Mission and Info are task tabs; a narrow tablet keeps Overview, Activity, Info", async ({
    page,
    request,
  }, testInfo) => {
    // mobile-app unit 3: the phone lost the Mission sub-tabs.
    task = await seedTask(request, { title: "Inspect the mobile mission" });
    await page.goto(`/tasks/${task.taskId}`);
    await page.getByTestId("mission-tab-mission").click();
    await expect(page.getByTestId("mission-compact-tabs")).toHaveCount(0);
    await expect(page.getByTestId("mission-panel-activity")).toBeVisible();
    await page.getByTestId("pane-tab-info").click();

    await page.getByTestId("record-node-req").click();
    await expect(page.getByTestId("artifact-panel")).toBeVisible();
    for (const action of ["artifact-close", "artifact-open-document"]) {
      const box = await page.getByTestId(action).boundingBox();
      expect(box?.height, `${action} needs a compact touch target`).toBeGreaterThanOrEqual(44);
      expect(box?.width, `${action} needs a compact touch target`).toBeGreaterThanOrEqual(44);
    }
    await page.waitForTimeout(200);
    await page.screenshot({
      path: testInfo.outputPath("mobile-mission-detail.png"),
      fullPage: false,
    });

    await page.getByTestId("artifact-close").click();
    await expect(page.getByTestId("artifact-panel")).toHaveCount(0);
    await expect(page.getByTestId("pane-tab-info")).toHaveAttribute("aria-checked", "true");

    await page.setViewportSize({ width: 960, height: 700 }); // columns need a landscape tablet
    await page.getByTestId("mission-tab-mission").click();
    await expect(page.getByTestId("mission-compact-tabs").getByRole("tab")).toHaveText(["Overview", "Activity", "Info"]);
    const shiplog = page.getByTestId("mission-open-ships-log");
    await expect(shiplog).toHaveRole("link");
    await expect(shiplog).toHaveAttribute("href", "/projects");
    await expect(shiplog).not.toHaveAttribute("role", "tab");
    await expect(shiplog).toHaveText("Shiplog");
    // a tablet draws it at the mouse size: what a finger meets is the box with its transparent area
    expect((await touchOf(shiplog)).areaH).toBeGreaterThanOrEqual(44);
  });
});
