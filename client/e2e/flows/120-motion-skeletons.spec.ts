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
import path from "node:path";

import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { cleanupProject, type SeededProject } from "../helpers/fixtures";
import { mockInbox } from "../helpers/inbox-fixture";
import { CRIT, seedTriageDevices } from "../helpers/triage-devices-fixture";
import { measure } from "../helpers/touch-measure";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const TABLET_WIDE = { width: 1180, height: 820 };
const DESKTOP = { width: 1440, height: 900 };
const SHOTS = process.env.MOTION_SHOTS;
const DELAY_MS = 600;

/** Every API read waits, so the loading state is on screen long enough to look at. */
async function slowApi(page: Page): Promise<void> {
  await page.route("**/api/**", async (route) => {
    if (route.request().method() === "GET") await new Promise((r) => setTimeout(r, DELAY_MS));
    await route.fallback();
  });
}

/**
 * Counts layout shift (CLS) from the first frame on. `headFlap` is for ONE width only, 820px touch (board and, since unit 14 landed, Triage):
 * there the title bar's tool row re-wraps endlessly on its own (head 134 <-> 92px, also on origin/main without any
 * skeleton; tracked in follow-ups.md, "From unit 12"). A shift is left out only when EVERYTHING it moved is on a short
 * whitelist (title bar, nav rail, and the body it pushes down when an entry also names a title-bar node); anything else (banner, row, card, skeleton) counts.
 */
async function watchShift(page: Page, headFlap = false): Promise<void> {
  await page.addInitScript((flap) => {
    const w = window as unknown as { __cls: number; __shifts: string[] };
    w.__cls = 0;
    w.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as Array<{ hadRecentInput: boolean; value: number; sources?: Array<{ node?: Element }> }>) {
        if (e.hadRecentInput) continue;
        const moved = (e.sources ?? []).map((s) => s.node as Element | undefined).filter((n): n is Element => !!n); // a pseudo-element has no node
        // Only what the title bar's re-wrap itself moves may be left out; a banner, a row, a card or a skeleton block counts.
        // The head's re-wrap also pushes the body below it (.inbox-body), but ONLY in an entry that names a head node too:
        // a banner above the body moves the body alone, and that counts.
        const inHead = (n: Element) => !!n.closest?.('.page-head, .sw-rail-item');
        if (flap && moved.some(inHead) && moved.every((n) => inHead(n) || n.matches?.('.inbox-body'))) continue;
        w.__cls += e.value;
        const what = (e.sources ?? []).map((s) => (s.node ? `${s.node.tagName}.${String((s.node as HTMLElement).className).slice(0, 40)}` : "?"));
        w.__shifts.push(`${e.value.toFixed(3)} ${what.join(" | ")}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  }, headFlap);
}

const shift = (page: Page) => page.evaluate(() => (window as unknown as { __cls: number }).__cls);
const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts.join("\n"));
/** Running animations; `headFlap` leaves out those in the title bar (the 820px touch re-wrap, see watchShift). */
const running = (page: Page, headFlap = false) =>
  page.evaluate((flap) =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running")
      .filter((a) => !(flap && ((a.effect as KeyframeEffect | null)?.target as HTMLElement | null)?.closest?.(".page-head")))
      .map((a) => {
        const t = (a.effect as KeyframeEffect | null)?.target as HTMLElement | null;
        return `${(a as CSSAnimation).animationName ?? a.id} on ${t?.tagName}.${String(t?.className).slice(0, 40)}`;
      }),
  headFlap);

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
}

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
async function expectLoadThenReady(page: Page, url: string, skeleton: string, ready: ReturnType<Page["getByTestId"]>, name: string, headFlap = false): Promise<void> {
  await watchShift(page, headFlap);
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
      await expectLoadThenReady(page, "/", "board-skeleton", page.getByTestId(/^task-card-|task-board-columns|phone-board-pane/).first(), `${name}-board`, name === "tablet");
      await expect.poll(() => running(page, name === "tablet")).toEqual([]);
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
      await expectLoadThenReady(page, "/triage", "triage-skeleton", page.getByTestId(`triage-item-${CRIT}`), `${name}-triage`, name === "tablet");
      await expect.poll(() => running(page, name === "tablet")).toEqual([]);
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

for (const [label, viewport, flap] of [["phone", PHONE, false], ["820px touch, title-bar exclusion on", TABLET, true]] as const) {
  test.describe(`the shift counter works (${label})`, { tag: ["@FR-01.64"] }, () => {
    test.use({ viewport, hasTouch: true, isMobile: viewport === PHONE, contextOptions: { reducedMotion: "reduce" } });
    test("a 200px banner that arrives with the data is counted, so a pass means something", async ({ page }) => {
      await mockInbox(page);
      await slowApi(page);
      await watchShift(page, flap);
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
  test("a 200px banner inserted ABOVE .inbox-body is still counted with the title-bar exclusion on", async ({ page }) => {
    await mockInbox(page);
    await slowApi(page);
    await watchShift(page, true);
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
