/*
 * Spec 120 - motion and loading placeholders (FR-01.64, iterate-2026-12-09-12-motion-skeletons).
 *
 * Reduced motion (the everyday state): after a navigation nothing is mid-transition
 * and every screen shows its loading, ready or error state in full. Motion allowed:
 * the phone slides a task in and out, tabs do not move. Board, Inbox and Triage keep
 * layout shift under 0.1 when the data arrives; a skeleton stands where the list will be.
 * The API is delayed so the loading state can be seen and measured.
 * Set MOTION_SHOTS to a folder to keep the screenshots.
 */
import { test, expect, type Page } from "@playwright/test";

import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { cleanupProject, type SeededProject } from "../helpers/fixtures";
import { mockInbox } from "../helpers/inbox-fixture";
import { CRIT, seedTriageDevices } from "../helpers/triage-devices-fixture";
import { measure } from "../helpers/touch-measure";
import { DESKTOP, PHONE, TABLET, TABLET_WIDE, headerShift, running, shift, shifts, shot, slowApi, watchShift } from "../helpers/motion-measure";

let board: BoardFixture | undefined;
let triage: SeededProject[] = [];
test.beforeEach(async ({ page, request }, info) => {
  board = await seedBoard(page, request, "120-motion");
  if (/triage/.test(info.title)) triage = await seedTriageDevices(request);
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
  for (const p of triage) await cleanupProject(request, p);
  triage = [];
});

/** The skeleton stands first, then the ready state replaces it, with almost no shift. */
async function expectLoadThenReady(page: Page, url: string, skeleton: string, ready: ReturnType<Page["getByTestId"]>, name: string): Promise<void> {
  await watchShift(page);
  await page.goto(url);
  const stand = page.getByTestId(skeleton).first();
  await expect(stand).toBeVisible();
  await expect(stand.locator('[role="status"][aria-busy="true"]').or(stand.and(page.locator('[role="status"]'))).first()).toBeVisible();
  await shot(page, `${name}-loading`);
  await expect(ready).toBeVisible({ timeout: 35_000 });
  await expect(page.getByTestId(skeleton)).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await shift(page), `${name}: layout shift\n${await shifts(page)}`).toBeLessThan(0.1);
  await shot(page, `${name}-ready`);
}

const WIDTHS: Array<[string, { width: number; height: number }, boolean]> = [
  ["phone", PHONE, true],
  ["tablet", TABLET, true],
  ["tablet-wide", TABLET_WIDE, true],
  ["desktop", DESKTOP, false],
];

for (const [name, viewport, touch] of WIDTHS) {
  test.describe(`${name}, reduced motion`, { tag: ["@FR-01.64"] }, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch && name === "phone", contextOptions: { reducedMotion: "reduce" } });

    test(`${name}: board: skeleton, then the board; nothing moves`, async ({ page }) => {
      await slowApi(page);
      await expectLoadThenReady(page, "/", "board-skeleton", page.getByTestId(/^task-card-|task-board-columns|phone-board-pane/).first(), `${name}-board`);
      await expect.poll(() => running(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });

    test(`${name}: inbox: skeleton, then the rows`, async ({ page }) => {
      await mockInbox(page);
      await slowApi(page);
      await expectLoadThenReady(page, "/inbox", "inbox-skeleton", page.getByTestId("inbox-card-q-a"), `${name}-inbox`);
      await expect.poll(() => running(page)).toEqual([]);
    });

    test(`${name}: triage: skeleton, then the findings`, async ({ page }) => {
      await slowApi(page);
      await expectLoadThenReady(page, "/triage", "triage-skeleton", page.getByTestId(`triage-item-${CRIT}`), `${name}-triage`);
      await expect.poll(() => running(page)).toEqual([]);
    });

    test(`${name}: projects: skeleton, then the gallery`, async ({ page }) => {
      await slowApi(page);
      await page.goto("/projects");
      await expect(page.getByTestId("projects-skeleton")).toBeVisible();
      await shot(page, `${name}-projects-loading`);
      await expect(page.getByTestId("projects-skeleton")).toHaveCount(0, { timeout: 35_000 });
      await expect.poll(() => running(page)).toEqual([]);
    });
  });
}

test.describe("phone navigation", { tag: ["@FR-01.64"] }, () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test.describe("reduced motion", () => {
    test.use({ contextOptions: { reducedMotion: "reduce" } });
    test("after a navigation into a task and back nothing is mid-transition", async ({ page }) => {
      await page.goto("/");
      const card = page.getByTestId(/^task-card-/).first();
      await expect(card).toBeVisible();
      await card.click();
      await expect(page).toHaveURL(/\/tasks\//);
      await expect.poll(() => running(page)).toEqual([]);
      const style = await page.getByTestId("main-scroll-container").evaluate((el) => {
        const s = getComputedStyle(el);
        return { opacity: s.opacity, transform: s.transform, animations: el.getAnimations().length };
      });
      expect(style).toEqual({ opacity: "1", transform: "none", animations: 0 });
      await page.goBack();
      await expect(page.getByTestId("phone-board-pane")).toBeVisible();
      await expect.poll(() => running(page)).toEqual([]);
    });
  });

  test.describe("motion welcome", () => {
    test.use({ contextOptions: { reducedMotion: "no-preference" } });
    test("a task slides in, a tab switch does not move, and both end in place", async ({ page }) => {
      await page.goto("/");
      const scroller = page.getByTestId("main-scroll-container");
      const card = page.getByTestId(/^task-card-/).first();
      await expect(card).toBeVisible();
      await page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('[data-testid="main-scroll-container"]')!;
        (window as unknown as { __seen: number }).__seen = 0;
        const orig = el.animate.bind(el);
        el.animate = (k: Keyframe[] | PropertyIndexedKeyframes | null, o?: number | KeyframeAnimationOptions) => {
          (window as unknown as { __seen: number }).__seen++;
          return orig(k, o);
        };
      });
      await page.getByRole("navigation", { name: "Primary" }).locator('a[href="/inbox"]').click();
      await expect(page).toHaveURL(/\/inbox$/);
      expect(await page.evaluate(() => (window as unknown as { __seen: number }).__seen), "tab switch").toBe(0);
      await page.getByRole("navigation", { name: "Primary" }).locator('a[href="/"]').click();
      await card.click();
      await expect(page).toHaveURL(/\/tasks\//);
      // A transform on the page area is the containing block of position:fixed children: none may be on screen during the slide.
      const fixedNow = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".scene-fore *")]
          .filter((n) => getComputedStyle(n).position === "fixed" && n.getBoundingClientRect().width > 0)
          .map((n) => `${n.tagName}.${String(n.className).slice(0, 40)}`),
      );
      expect(fixedNow, "fixed elements inside the animated page area").toEqual([]);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __seen: number }).__seen), { message: "push" }).toBe(1);
      await expect.poll(() => scroller.evaluate((el) => el.getAnimations().length)).toBe(0);
      expect(await scroller.evaluate((el) => ({ o: getComputedStyle(el).opacity, t: getComputedStyle(el).transform }))).toEqual({ o: "1", t: "none" });
      await page.goBack();
      await expect(page.getByTestId("phone-board-pane")).toBeVisible();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __seen: number }).__seen), { message: "pop" }).toBe(2);
      await expect.poll(() => scroller.evaluate((el) => el.getAnimations().length)).toBe(0);
    });
  });

  test("the loading states stay inside the touch rules", async ({ page }) => {
    await mockInbox(page);
    await slowApi(page);
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-skeleton")).toBeVisible();
    expect(await measure(page, "smallText(12)")).toEqual([]);
    expect(await measure(page, "smallTargets(44)")).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});

for (const [label, viewport] of [["phone", PHONE], ["820px touch", TABLET]] as const) {
  test.describe(`the shift counter works (${label})`, { tag: ["@FR-01.64"] }, () => {
    test.use({ viewport, hasTouch: true, isMobile: viewport === PHONE, contextOptions: { reducedMotion: "reduce" } });
    test("a 200px banner that arrives with the data is counted, so a pass means something", async ({ page }) => {
      await mockInbox(page);
      await slowApi(page);
      await watchShift(page);
      await page.goto("/inbox");
      await expect(page.getByTestId("inbox-card-q-a")).toBeVisible({ timeout: 35_000 });
      await page.waitForTimeout(400);
      expect(await shift(page)).toBeLessThan(0.1);
      await page.evaluate(() => {
        const banner = document.createElement("div");
        banner.style.height = "200px";
        banner.textContent = "late banner";
        document.querySelector('[data-testid="inbox-list-column"]')!.prepend(banner);
      });
      await expect.poll(() => shift(page)).toBeGreaterThan(0.1);
    });
  });
}

test.describe("the shift counter works (820px touch: a shell sibling above the body)", { tag: ["@FR-01.64"] }, () => {
  test.use({ viewport: TABLET, hasTouch: true, contextOptions: { reducedMotion: "reduce" } });
  test("a 200px banner inserted ABOVE .inbox-body is still counted", async ({ page }) => {
    await mockInbox(page);
    await slowApi(page);
    await watchShift(page);
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-card-q-a")).toBeVisible({ timeout: 35_000 });
    await page.waitForTimeout(400);
    expect(await shift(page)).toBeLessThan(0.1);
    await page.evaluate(() => {
      const banner = document.createElement("div");
      banner.style.height = "200px";
      banner.textContent = "late banner";
      document.querySelector(".inbox-body")!.before(banner);
    });
    await expect.poll(() => shift(page)).toBeGreaterThan(0.1);
  });
});

test.describe("the shift counter works (820px touch: Triage tiles)", { tag: ["@FR-01.64"] }, () => {
  test.use({ viewport: TABLET, hasTouch: true, contextOptions: { reducedMotion: "reduce" } });
  test("triage: a tile row pushed on its own (no title-bar node in the entry) is counted", async ({ page }) => {
    await slowApi(page);
    await watchShift(page);
    await page.goto("/triage");
    await expect(page.getByTestId(`triage-item-${CRIT}`)).toBeVisible({ timeout: 35_000 });
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const gap = document.createElement("div");
      gap.style.height = "200px";
      document.querySelector('[data-testid="triage-summary"]')!.before(gap);
    });
    await expect.poll(() => shift(page)).toBeGreaterThan(0.1);
  });
});

test.describe("the shift counter works inside the tablet title bar", { tag: ["@FR-01.64"] }, () => {
  test.use({ viewport: TABLET, hasTouch: true, contextOptions: { reducedMotion: "reduce" } });
  test("a shift confined to the tools and end group is counted", async ({ page }) => {
    await watchShift(page);
    await page.goto("/");
    await expect(page.getByTestId("task-board-columns")).toBeVisible();
    const head = page.getByTestId('task-board-header');
    for (const selector of ['.page-head-end', '.page-head-tools']) {
      const group = head.locator(selector);
      await expect(group).toBeVisible();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
      const before = { total: await shift(page), header: await headerShift(page) };
      await group.evaluate((el) => Object.assign((el as HTMLElement).style, { position: 'relative', top: '24px' }));
      await expect.poll(() => headerShift(page), { message: `attributed shift from ${selector}` }).toBeGreaterThan(before.header);
      expect(await shift(page)).toBeGreaterThan(before.total);
    }
  });
});

test.describe("an error is not a skeleton", { tag: ["@FR-01.64"] }, () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: "reduce" } });
  test("a failed task list shows the error state in full, no skeleton left", async ({ page }) => {
    await page.route("**/api/external/tasks*", (r) => r.fulfill({ status: 500, json: { error: "boom" } }));
    await page.goto("/");
    await expect(page.getByTestId("task-board-load-error")).toBeVisible({ timeout: 35_000 });
    await expect(page.getByTestId("board-skeleton")).toHaveCount(0);
    await expect.poll(() => running(page)).toEqual([]);
  });
});
