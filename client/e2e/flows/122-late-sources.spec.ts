/*
 * Spec 122 - late sources (FR-01.64, FR-01.71): Leadwright answers after the Inbox rows, and a Triage scope switch
 * to a project whose list is still loading. Measured in a real browser on the isolated stack.
 * Set MOTION_SHOTS to a folder to keep the screenshots.
 */
import { test, expect } from "@playwright/test";

import { cleanupProject, type SeededProject } from "../helpers/fixtures";
import { mockInbox } from "../helpers/inbox-fixture";
import { CRIT, seedTriageDevices } from "../helpers/triage-devices-fixture";
import { DESKTOP, PHONE, shift, shifts, shot, watchShift } from "../helpers/motion-measure";
import type { Page } from "@playwright/test";

let triage: SeededProject[] = [];
test.beforeEach(async ({ request }, info) => {
  if (/triage/.test(info.title)) triage = await seedTriageDevices(request);
});
test.afterEach(async ({ request }) => {
  for (const p of triage) await cleanupProject(request, p);
  triage = [];
});

const LATE_MS = 3000;
const MEASURED_LATE_WATCHER_CLS_BOUND = 0.1; // measured 0.052 (390x844, reduced motion, a second question 80px+ below the paired one on screen): the one inserted row pushes it
const WATCHER_ITEM = {
  itemId: "item-w", rev: 1, kind: "watcher_answer", assistantId: "watcher", assistantName: "Campaign assistant", at: "2026-12-08T07:30:00Z",
  reason: "a watcher in stage proposes asks to answer the watched session", outputName: null, sessionTaskId: "task-a", messageText: null,
  messageToName: null, work: null, decidedBy: null, consentText: null,
  watcher: {
    stage: "acts", form: "answer", proposedAnswer: "Yes, count refunded orders too.", why: "a watcher in stage proposes asks to answer the watched session",
    question: "open", questionText: "Should the summary count refunded orders as well?", sessionTitle: "Export: add the yearly summary",
    answerLength: null, answerSha256: null, fullAnswer: null,
  },
};

/** A second session with its own question in the same project, so a row lies below the first session's question. */
async function secondSession(page: Page): Promise<void> {
  const AT = "2026-12-08T06:00:00Z";
  const task = {
    taskId: "task-b", sessionUuid: "5c1d7a90-2222-4222-8222-222222222222", cwd: "C:/tmp", pluginDirs: [], title: "Docs: refresh the guide",
    projectId: "proj-a", state: "idle", createdAt: AT, launchedAt: AT, inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
  };
  const a = { taskId: "task-a", sessionUuid: "5c1d7a90-1111-4111-8111-111111111111", cwd: "C:/tmp", pluginDirs: [], title: "Export: add the yearly summary", projectId: "proj-a", state: "idle", createdAt: "2026-12-08T07:00:00Z", launchedAt: "2026-12-08T07:00:00Z", inbox: task.inbox };
  await page.route("**/api/reminders/**", (r) => r.fulfill({ json: { projects: [] } })); // the two questions stand at the top
  await page.route("**/api/org/learning-fold-reminders", (r) => r.fulfill({ json: { reminders: [] } }));
  await page.route("**/api/external/tasks*", (r) => r.fulfill({ json: { tasks: [a, task] } }));
  await page.route("**/api/external/inbox", (r) =>
    r.fulfill({
      json: {
        items: [
          { kind: "text_question", taskId: "task-a", sessionUuid: a.sessionUuid, taskTitle: a.title, questionId: "q-a", questionText: "Should the summary count refunded orders as well?", bestEffort: true },
          { kind: "text_question", taskId: "task-b", sessionUuid: task.sessionUuid, taskTitle: task.title, questionId: "q-b", questionText: "Which heading style should the guide use?", bestEffort: true },
        ],
      },
    }),
  );
}

/** Leadwright answers LATE_MS after the rows are on screen. */
async function lateAssistantItems(page: Page, items: unknown[]): Promise<void> {
  await page.route("**/api/org/assistant-items", async (route) => {
    await new Promise((r) => setTimeout(r, LATE_MS));
    await route.fulfill({ json: { items } });
  });
}

test.describe("late sources on the phone (Inbox)", { tag: ["@FR-01.64", "@FR-01.71"] }, () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: "reduce" } });

  // Measured on a real browser (390x844, reduced motion): the proposal is paired under the question the rows already show.
  // The shift of that ONE inserted row is the known trade-off of FR-01.71 (pairing) against zero shift; the bound is asserted.
  test("a watcher proposal that arrives after the rows is paired under its question; the shift is measured", async ({ page }, info) => {
    await mockInbox(page);
    await secondSession(page);
    await lateAssistantItems(page, [WATCHER_ITEM]);
    await watchShift(page);
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-card-q-a")).toBeVisible({ timeout: 35_000 });
    await page.waitForTimeout(400);
    // Honest set-up: another session's question lies BELOW the paired question, inside the viewport, so the inserted row can push it.
    const q = (await page.getByTestId("inbox-card-q-a").boundingBox())!;
    const below = (await page.getByTestId("inbox-card-q-b").boundingBox())!;
    expect(below.y).toBeGreaterThan(q.y);
    expect(below.y + below.height).toBeLessThan(PHONE.height - 80); // fully on screen, above the tab bar
    const before = await shift(page);
    expect(before, `rows before the late answer\n${await shifts(page)}`).toBeLessThan(0.1);
    const pair = page.getByTestId("inbox-assistant-item-item-w");
    await expect(pair).toBeVisible({ timeout: 35_000 });
    expect(await pair.getAttribute("data-placement")).toBe("pair");
    await page.waitForTimeout(400);
    const after = await shift(page);
    info.annotations.push({ type: "measured-cls-late-watcher", description: String(after) });
    console.log(`MEASURED late-watcher CLS (phone 390x844, reduced motion): ${after.toFixed(4)}\n${await shifts(page)}`);
    expect(after, `late watcher\n${await shifts(page)}`).toBeLessThan(MEASURED_LATE_WATCHER_CLS_BOUND);
    await shot(page, "phone-inbox-late-watcher");
  });

  test("with no rows and an answer out, the Checking card stands in its own plate", async ({ page }) => {
    await mockInbox(page);
    await page.route("**/api/external/inbox", (r) => r.fulfill({ json: { items: [] } }));
    await page.route("**/api/external/tasks*", (r) => r.fulfill({ json: { tasks: [] } }));
    await page.route("**/api/reminders/**", (r) => r.fulfill({ json: { projects: [] } }));
    await page.route("**/api/org/learning-fold-reminders", (r) => r.fulfill({ json: { reminders: [] } }));
    await lateAssistantItems(page, []);
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-late-checking")).toBeVisible({ timeout: 35_000 });
    await shot(page, "phone-inbox-checking");
  });
});

for (const [name, viewport, touch] of [["phone", PHONE, true], ["desktop", DESKTOP, false]] as const) {
  test.describe(`triage scope switch (${name})`, { tag: ["@FR-01.64"] }, () => {
    test.use({ viewport, hasTouch: touch, isMobile: name === "phone", contextOptions: { reducedMotion: "reduce" } });
    test(`${name}: triage: switching to a project that is still loading shows the Loading card, not a blank body`, async ({ page }) => {
      const [harbor, docs] = triage;
      // Docs answers late: the first load waits for it (skeleton). Scoping to Harbor ends that wait, the list shows; scoping to docs then loads.
      await page.route(`**/api/triage/${docs!.projectId}`, async (route) => {
        await new Promise((r) => setTimeout(r, 25_000));
        await route.fallback();
      });
      await page.goto("/triage");
      await expect(page.getByTestId("triage-skeleton")).toBeVisible();
      await page.getByTestId("project-filter-dropdown").first().click();
      await page.getByTestId(`project-filter-dropdown-item-${harbor!.projectId}`).click();
      await expect(page.getByTestId(`triage-item-${CRIT}`)).toBeVisible({ timeout: 35_000 });
      await page.getByTestId("project-filter-dropdown").first().click();
      await page.getByTestId(`project-filter-dropdown-item-${docs!.projectId}`).click();
      const card = page.getByTestId("triage-loading-scope");
      await expect(card).toBeVisible();
      await expect(card).toHaveText("Loading Lighthouse docs…");
      await expect(card).toHaveClass(/inbox-card/);
      await expect(page.getByTestId("triage-skeleton")).toHaveCount(0);
      await shot(page, `${name}-triage-scope-loading`);
    });
  });
}
