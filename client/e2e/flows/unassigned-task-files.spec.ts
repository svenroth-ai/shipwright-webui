import { test, expect } from "@playwright/test";
import { cleanupTask, seedTask } from "../helpers/fixtures";

for (const width of [390, 820, 1440]) {
  // @covers FR-01.02
  test(`Files for a projectless task at ${width}px never requests a synthetic project`, async ({ page, request }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const task = await seedTask(request, { title: "Prepare the synthetic product preview", files: { "private-source.md": "# Fixture" } });
    try {
      const treeRequests: string[] = [];
      page.on("request", req => {
        if (req.url().includes("/api/external/projects/unassigned/tree")) treeRequests.push(req.url());
      });
      await page.goto(`/tasks/${task.taskId}`);
      await expect(page.getByTestId("task-detail-page")).toBeVisible();
      if (width < 1200) await page.getByTestId("pane-tab-left").click();
      const empty = page.getByTestId("folder-tree-unassigned").filter({visible:true});
      await expect(empty).toBeVisible();
      await expect(empty).toContainText("This task has no assigned project.");
      await expect(page.getByTestId("folder-tree-error").filter({visible:true})).toHaveCount(0);
      await expect(page.getByTestId("folder-tree-row-private-source.md")).toHaveCount(0);
      expect(treeRequests).toHaveLength(0);
      await page.screenshot({path: info.outputPath(`unassigned-files-${width}.png`),animations:"disabled"});
    } finally {
      await cleanupTask(request, task.taskId);
    }
  });
}
