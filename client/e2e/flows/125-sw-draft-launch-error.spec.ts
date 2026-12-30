/*
 * Spec 125 - why `sw` did not start a saved 2.0 draft (FR-01.01): its own sentence, with a long path, wraps on a line
 * of its own inside the board card, the list row and the phone row. Layout only shows in a real browser.
 */
import { test, expect, type Page } from "@playwright/test";

const AT = "2026-12-08T07:00:00Z";
const REASON = "Change ID already exists: blue-button. Continue in its worktree: C:\\Users\\Operator\\01_Development\\a-rather-long-project-folder\\.worktrees\\sw\\blue-button-with-a-much-longer-name";
const PROJECT = { id: "proj-sw", name: "Demo", path: "C:/tmp/demo", profile: "generic", status: "active", lastActive: AT, createdAt: AT, settings: { shipwrightVersion: "2.0" } };
const DRAFT = {
  taskId: "draft-1", sessionUuid: "5c1d7a90-3333-4333-8333-333333333333", cwd: "C:/tmp/demo", pluginDirs: [], title: "Blue button",
  projectId: "proj-sw", state: "draft", actionId: "new-iterate", boardColumn: "backlog", createdAt: AT,
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
};

async function mock(page: Page) {
  await page.route("**/api/projects", (r) => r.fulfill({ json: { data: [PROJECT] } }));
  await page.route("**/api/external/tasks*", (r) => r.fulfill({ json: { tasks: [DRAFT] } }));
  await page.route("**/sw-changes", (r) => r.fulfill({ status: 409, json: { error: REASON } }));
}

/** The sentence lies wholly inside `box`, on more than one line, and nothing in `box` is cut off. */
async function expectWrappedInside(page: Page, box: ReturnType<Page["locator"]>) {
  const error = page.getByTestId("terminal-launch-error");
  await expect(error).toHaveText(REASON);
  const outer = (await box.boundingBox())!;
  const inner = (await error.boundingBox())!;
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 1);
  expect(inner.height).toBeGreaterThan(30);
  expect(await error.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
}

const launch = (page: Page) => page.getByTestId("terminal-launch-solid-launch").click();

test.describe("sw's refusal of a saved draft", { tag: ["@smoke", "@FR-01.01"] }, () => {
  test.describe("desktop", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("wraps inside the board card", async ({ page }) => {
      await mock(page);
      await page.goto("/?view=board");
      await launch(page);
      await expectWrappedInside(page, page.getByTestId("task-card-draft-1"));
    });

    test("wraps inside the list row and does not widen the table", async ({ page }) => {
      await mock(page);
      await page.goto("/?view=list");
      const table = page.locator("table");
      const before = (await table.boundingBox())!.width;
      await launch(page);
      await expectWrappedInside(page, page.getByTestId("task-list-cell-draft-1-actions"));
      expect((await table.boundingBox())!.width).toBeLessThanOrEqual(before + 1);
    });
  });

  test.describe("phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("wraps below the title in the list row", async ({ page }) => {
      await mock(page);
      await page.goto("/?view=list");
      const title = page.locator(".phone-list-title");
      const before = (await title.boundingBox())!.width;
      await launch(page);
      await expectWrappedInside(page, page.locator(".phone-list-row"));
      expect((await title.boundingBox())!.width).toBeGreaterThanOrEqual(before);
    });
  });
});
