/*
 * Spec 127 - lost controls restored (FR-01.04, FR-01.10; iterate-2026-12-17-lost-controls), real browser, isolated stack.
 *  (1) a waiting AskUserQuestion row in the Inbox can be dismissed: row menu on desktop, bottom sheet on a phone, and the
 *      details; the other question kinds offer no Dismiss;
 *  (2) the Mission artifact panel shows the live pull request status next to the PR link.
 * Launch-cancel is proven at unit level (it needs a live pty for the injection). Set MOTION_SHOTS to keep screenshots.
 */
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

import { cleanupProject, cleanupTask, seedProject, seedTask, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { mockInbox } from "../helpers/inbox-fixture";
import { DESKTOP, PHONE, SHOTS, TABLET } from "../helpers/motion-measure";
import { writeFiles } from "../helpers/temp-dir";

const SESSION = "5c1d7a90-1111-4111-8111-111111111111";
const ASK = {
  kind: "ask_tool", taskId: "task-a", sessionUuid: SESSION, taskTitle: "Export: add the yearly summary", toolUseId: "toolu_dismiss_1",
  toolName: "AskUserQuestion", input: { parts: [{ question: "Which export format should the summary use?", options: ["CSV", "PDF"] }] }, bestEffort: true,
};
const TEXT = { kind: "text_question", taskId: "task-a", sessionUuid: SESSION, taskTitle: "Export: add the yearly summary", questionId: "q-a", questionText: "Should the summary count refunded orders as well?", bestEffort: true };

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
}

/** The Inbox with one waiting AskUserQuestion; the dismiss route removes it from the next list answer. */
async function askInbox(page: Page, withText: boolean): Promise<{ dismissed: string[] }> {
  await mockInbox(page);
  const state = { dismissed: [] as string[] };
  await page.route("**/api/external/inbox", (r) => r.fulfill({ json: { items: [...(state.dismissed.length ? [] : [ASK]), ...(withText ? [TEXT] : [])] } }));
  await page.route("**/api/external/inbox/*/dismiss", (r) => {
    state.dismissed.push(decodeURIComponent(new URL(r.request().url()).pathname.split("/").at(-2)!));
    return r.fulfill({ json: { ok: true, taskId: "task-a" } });
  });
  return state;
}

test.describe("Inbox: dismiss a waiting AskUserQuestion (desktop)", { tag: ["@FR-01.04"] }, () => {
  test.use({ viewport: DESKTOP });

  test("on a wide row the hover zone stays as decided (one primary button); Dismiss lives in the details", async ({ page }) => {
    await askInbox(page, true);
    await page.goto("/inbox");
    const row = page.getByTestId("inbox-card-toolu_dismiss_1");
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.hover();
    const zone = page.getByTestId("inbox-row-actions-toolu_dismiss_1");
    await expect(zone.getByRole("button")).toHaveCount(1);
    await expect(zone).toContainText("Answer in the terminal");
    await shot(page, "inbox-dismiss-desktop-row-hover");
    await expect(page.getByTestId("inbox-dismiss-toolu_dismiss_1")).toHaveCount(0);
  });

  test("the details offer Dismiss as a quiet secondary next to Open task", async ({ page }) => {
    const state = await askInbox(page, false);
    await page.goto("/inbox");
    await page.getByTestId("inbox-row-title-toolu_dismiss_1").click();
    const dismiss = page.getByTestId("inbox-dismiss-toolu_dismiss_1");
    await expect(dismiss).toBeVisible();
    await expect(page.getByTestId("inbox-open-task-toolu_dismiss_1")).toBeVisible();
    await shot(page, "inbox-dismiss-desktop-details");
    await dismiss.click();
    await expect(page.getByTestId("inbox-card-toolu_dismiss_1")).toHaveCount(0, { timeout: 10_000 });
    expect(state.dismissed).toEqual(["toolu_dismiss_1"]);
  });
});

test.describe("Inbox: Dismiss in the row menu (narrow row with a mouse)", { tag: ["@FR-01.04"] }, () => {
  test.use({ viewport: TABLET });

  test("the row menu offers Dismiss, which hides the question; a text question offers none", async ({ page }) => {
    const state = await askInbox(page, true);
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-card-toolu_dismiss_1")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("inbox-card-q-a").hover();
    await page.getByTestId("inbox-row-q-a-more").click();
    await expect(page.getByTestId("inbox-row-q-a-menu-details")).toBeVisible();
    await expect(page.getByTestId("inbox-row-q-a-menu-dismiss")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.getByTestId("inbox-card-toolu_dismiss_1").hover();
    await page.getByTestId("inbox-row-toolu_dismiss_1-more").click();
    const dismiss = page.getByTestId("inbox-row-toolu_dismiss_1-menu-dismiss");
    await expect(dismiss).toHaveText("Dismiss");
    await shot(page, "inbox-dismiss-tablet-menu");
    await dismiss.click();
    await expect(page.getByTestId("inbox-card-toolu_dismiss_1")).toHaveCount(0, { timeout: 10_000 });
    expect(state.dismissed).toEqual(["toolu_dismiss_1"]);
    await expect(page.getByTestId("inbox-card-q-a")).toBeVisible();
  });
});

test.describe("Inbox: dismiss a waiting AskUserQuestion (phone)", { tag: ["@FR-01.04"] }, () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test("the row's actions sheet offers Dismiss at a 44px target and hides the question", async ({ page }) => {
    const state = await askInbox(page, false);
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-card-toolu_dismiss_1")).toBeVisible({ timeout: 20_000 });
    await shot(page, "inbox-dismiss-phone-list");
    await page.getByTestId("inbox-row-toolu_dismiss_1-more").tap();
    const dismiss = page.getByTestId("inbox-row-toolu_dismiss_1-menu-dismiss");
    await expect(dismiss).toBeVisible();
    const box = (await dismiss.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    await shot(page, "inbox-dismiss-phone-sheet");
    await dismiss.tap();
    await expect(page.getByTestId("inbox-card-toolu_dismiss_1")).toHaveCount(0, { timeout: 10_000 });
    expect(state.dismissed).toEqual(["toolu_dismiss_1"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});

const RUN_ID = "iterate-2026-12-17-lost-controls-e2e";
const PR_URL = "https://github.com/o/r/pull/7";

test.describe("Mission: live pull request status next to the PR link", { tag: ["@FR-01.04"] }, () => {
  test.describe.configure({ timeout: 120_000 });
  let project: SeededProject;
  let taskId = "";

  test.beforeEach(async ({ page, request }) => {
    taskId = "";
    project = await seedProject(request, { name: "LostControlsE2E", dirName: "sw-lost-controls", adopted: true });
    await setActiveProject(page, project.projectId);
  });
  test.afterEach(async ({ request }) => {
    if (taskId) await cleanupTask(request, taskId);
    await cleanupProject(request, project);
  });

  for (const [label, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
    test(`the artifact panel's Pull request row carries the pill (${label})`, async ({ page, request }) => {
      await page.setViewportSize(viewport);
      const task = await seedTask(request, { title: "Finalized iterate", projectId: project.projectId });
      taskId = task.taskId;
      await writeFiles(project.path, {
        [`.shipwright/iterate_active/${task.sessionUuid}.json`]: JSON.stringify({ run_id: RUN_ID, slug: "lost-controls-e2e", branch: "iterate/lost-controls-e2e", main_root: project.path, session_id: task.sessionUuid, created_at: "2026-12-17T10:00:00Z" }),
        [`.shipwright/planning/iterate/${RUN_ID}/mini-plan.md`]: "# Fixture\n\nTouches FR-01.04.\n\n## Affected Boundaries\n\nnone\n",
        "shipwright_events.jsonl": JSON.stringify({ id: "evt-lc-1", type: "work_completed", ts: "2026-12-17T12:00:00Z", adr_id: RUN_ID, commit: "abc1234def5678", summary: "Restore the lost controls.", spec_impact: "modify", affected_frs: ["FR-01.04"], tests: { passed: 3, total: 3 } }) + "\n",
      });
      // The real context, with the delivery's pull request filled in (the real chain needs the project's git remote).
      await page.route("**/api/external/tasks/*/mission-context", async (route) => {
        const res = await route.fetch();
        const body = await res.json();
        for (const a of body.context?.artifacts ?? []) if (a.kind === "commit" && a.detail) Object.assign(a.detail, { prNumber: 7, prUrl: PR_URL, merge: "pending" });
        await route.fulfill({ response: res, json: body });
      });
      let asked = 0;
      await page.route("**/api/external/pr-status*", (r) => {
        asked += 1;
        return r.fulfill({ json: { state: "open", merged: false } });
      });

      await page.goto(`/tasks/${taskId}`);
      await page.getByTestId("mission-tab-mission").click();
      // The run-result delivery row (both form factors): the number, and the live status in the same narrow column.
      const delivery = page.getByTestId("run-result-delivery");
      await expect(delivery.getByRole("link", { name: "#7" })).toHaveAttribute("href", PR_URL);
      await expect(delivery.getByTestId("mission-pr-status-open")).toHaveText("Open");
      expect(asked).toBeGreaterThan(0);
      // The pill must not squeeze the statement beside it: compare the statement's width with and without the pill.
      const widthOf = () => delivery.locator(".t").evaluate((el) => el.getBoundingClientRect().width);
      const withPill = await widthOf();
      await delivery.locator(".mc-pr-status").evaluate((el) => ((el as HTMLElement).style.display = "none"));
      const without = await widthOf();
      await delivery.locator(".mc-pr-status").evaluate((el) => ((el as HTMLElement).style.display = ""));
      expect(without - withPill, `pill costs the statement ${without - withPill}px`).toBeLessThanOrEqual(30);
      await shot(page, `mission-pr-pill-${label}-delivery`);
      if (label === "desktop") {
        // The artifact panel's Pull request row.
        await page.getByTestId("artifact-link-commit").click();
        const row = page.getByTestId("artifact-commit-meta");
        await expect(row.getByRole("link", { name: "#7" })).toHaveAttribute("href", PR_URL);
        await expect(row.getByTestId("mission-pr-status-open")).toHaveText("Open");
        await shot(page, "mission-pr-pill-desktop-panel");
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
});
