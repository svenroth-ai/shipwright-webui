import { expect, test } from "@playwright/test";

import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject } from "../helpers/fixtures";
import { DESKTOP, TABLET } from "../helpers/triage-devices-page";

for (const viewport of [TABLET, DESKTOP]) {
  const touch = viewport === TABLET;
  test.describe(`launch failure layout at ${viewport.width}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    // @covers FR-01.38
    test("the Board keeps a launch error code inside its notice", async ({ page, request }) => {
      const project = await seedProject(request, { name: "Launch layout fixture" });
      try {
        const task = await seedTask(request, { title: "Launch the fittings check", projectId: project.projectId });
        try {
          await page.route(u => u.pathname.endsWith("/api/external/tasks"), async route => {
            const response = await route.fetch();
            const body = await response.json();
            for (const row of body.tasks ?? []) {
              if (row.taskId === task.taskId) row.state = "launch_failed";
            }
            await route.fulfill({ response, json: body });
          });
          await setActiveProject(page, project.projectId);
          await page.goto("/");
          const id = `task-card-failure-${task.taskId}`;
          const notice = page.getByTestId(id);
          const code = page.getByTestId(`${id}-code`);
          await expect(notice).toBeVisible();
          await expect(code).toHaveText("launch_failed");
          await page.evaluate(() => document.fonts.ready);
          const panel = (await notice.boundingBox())!;
          const badge = (await code.boundingBox())!;
          expect(badge.x).toBeGreaterThanOrEqual(panel.x);
          expect(badge.x + badge.width).toBeLessThanOrEqual(panel.x + panel.width);
          expect(badge.y).toBeGreaterThanOrEqual(panel.y);
          expect(badge.y + badge.height).toBeLessThanOrEqual(panel.y + panel.height);
        } finally {
          await cleanupTaskCwd(request, task);
        }
      } finally {
        await cleanupProject(request, project);
      }
    });
  });
}
