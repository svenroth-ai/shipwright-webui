/*
 * Spec 117 — Settings, Diagnostics and More (FR-01.38, campaign mobile-app unit 9).
 *
 * Phone: Settings is a list that opens one card per page, left again with the back
 * arrow; every control sits below its help text; 16px fields; Diagnostics and
 * More fit the width. Tablet and desktop keep every card on one page.
 */
import { test, expect, type Page } from "@playwright/test";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { measure } from "../helpers/touch-measure";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1440, height: 900 };

const CARDS: Array<[id: string, name: string, testId: string]> = [
  ["reminder-mail", "Reminder mail", "settings-reminder-mail"],
  ["task-states", "Task states", "task-states-card"],
  ["terminal", "Terminal", "settings-terminal"],
  ["standalone-view", "Standalone view", "standalone-view-card"],
  ["codex", "Codex", "settings-codex"],
  ["stack-profiles", "Stack profiles", "settings-stack-profiles"],
  ["actions", "Configure actions", "settings-configure-actions"],
];

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "117-settings");
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("main-scroll-container")).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}

/** Names every help text whose control does not start below it, and how many pairs were seen. */
function helpAboveControl(page: Page): Promise<{ pairs: number; offenders: string[] }> {
  return page.evaluate(() => {
    const offenders: string[] = [];
    let pairs = 0;
    for (const help of document.querySelectorAll<HTMLElement>("[data-settings-help]")) {
      const key = help.dataset.settingsHelp!;
      const control = document.getElementById(key) ?? document.querySelector(`[data-testid="${key}"]`);
      if (!control) {
        offenders.push(`${key}: no control with this id or test id`);
        continue;
      }
      pairs++;
      const gap = control.getBoundingClientRect().top - help.getBoundingClientRect().bottom;
      if (gap < -0.5) offenders.push(`${key}: starts ${Math.round(-gap)}px above the end of its help`);
    }
    return { pairs, offenders };
  });
}

function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push("page scrolls sideways");
    const root = document.querySelector('[data-testid="main-scroll-container"]')!;
    for (const el of root.querySelectorAll<HTMLElement>("*")) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollWidth > el.clientWidth + 1) {
        out.push(`${el.dataset.testid ?? el.className} scrolls sideways`);
      }
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.right > innerWidth + 0.5) out.push(`${el.dataset.testid ?? el.tagName} ends at ${r.right}`);
    }
    return out;
  });
}

async function touchRules(page: Page): Promise<void> {
  expect(await measure(page, "smallText(12)")).toEqual([]);
  expect(await measure(page, "smallFields(16)")).toEqual([]);
  expect(await measure(page, "smallTargets(44)")).toEqual([]);
}

/** The end of the page's scroller can be brought above the tab bar. */
async function endsAboveTabBar(page: Page): Promise<void> {
  const bottoms = await page.evaluate(() => {
    const barTop = document.querySelector('[data-testid="tab-bar"]')!.getBoundingClientRect().top;
    const shell = document.querySelector('[data-testid="main-scroll-container"]')!;
    return [...shell.querySelectorAll<HTMLElement>("*")]
      .filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.tagName !== "TEXTAREA")
      .map((s) => {
        s.scrollTop = s.scrollHeight;
        const last = [...s.children].filter((c) => c.getBoundingClientRect().height > 0).pop();
        return (last?.getBoundingClientRect().bottom ?? 0) - barTop;
      });
  });
  expect(bottoms.length).toBeGreaterThan(0);
  for (const past of bottoms) expect(past).toBeLessThanOrEqual(0.5);
}

test.describe("phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test("every desktop settings card opens on its own page and Back returns to the list", async ({ page }) => {
    await open(page, "/settings");
    const list = page.getByRole("list", { name: "Settings groups" });
    await expect(list.getByRole("link")).toHaveCount(CARDS.length);
    for (const [id, name, testId] of CARDS) {
      await list.getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL((u) => u.pathname === `/settings/${id}`);
      await expect(page.getByTestId(testId)).toBeVisible();
      await expect(page.getByTestId("settings-header").getByRole("heading")).toHaveText(name);
      for (const [other, , otherTestId] of CARDS) {
        if (other !== id) await expect(page.getByTestId(otherTestId)).toHaveCount(0);
      }
      await page.getByRole("button", { name: "Back to Settings" }).click();
      await expect(list).toBeVisible();
    }
    // the browser's own Back leaves a card as well
    await list.getByRole("link", { name: "Terminal", exact: true }).click();
    await page.goBack();
    await expect(list).toBeVisible();
  });

  test("on each card page: controls below their help, 16px fields, 44px targets, nothing wider than the screen", async ({ page }) => {
    let pairs = 0;
    for (const [id, , testId] of CARDS) {
      await open(page, `/settings/${id}`);
      await expect(page.getByTestId(testId)).toBeVisible();
      const seen = await helpAboveControl(page);
      expect(seen.pairs, `${id}: no help/control pair measured`).toBeGreaterThan(0);
      pairs += seen.pairs;
      expect(seen.offenders, id).toEqual([]);
      expect(await overflow(page), id).toEqual([]);
      await touchRules(page);
      await endsAboveTabBar(page);
    }
    expect(pairs).toBeGreaterThanOrEqual(10);
  });

  test("turning the phone keeps what was typed into an open card", async ({ page }) => {
    await open(page, "/settings/reminder-mail");
    await page.locator("#reminder-mail-recipient").fill("typed@example.test");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByTestId("standalone-view-card")).toBeVisible();
    await expect(page.locator("#reminder-mail-recipient")).toHaveValue("typed@example.test");
    await page.setViewportSize(PHONE);
    await expect(page.getByTestId("standalone-view-card")).toHaveCount(0);
    await expect(page.locator("#reminder-mail-recipient")).toHaveValue("typed@example.test");
  });

  test("a long unbroken value on Diagnostics wraps instead of widening the screen", async ({ page }) => {
    await page.route("**/api/diagnostics", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      const claudeCli = { ...body.claudeCli, raw: "x".repeat(160), supported: false };
      await route.fulfill({ response: res, json: { ...body, claudeCli } });
    });
    await open(page, "/diagnostics");
    await expect(page.getByTestId("cli-upgrade-hint")).toBeVisible();
    expect(await overflow(page)).toEqual([]);
    await open(page, "/more");
    await expect(page.getByText("1 warning")).toBeVisible();
    expect(await overflow(page)).toEqual([]);
  });

  test("the proxy-port field of Codextender also follows its help", async ({ page }) => {
    await page.route("**/api/settings", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const res = await route.fetch();
      const body = await res.json();
      const patch = { codexIntegrationMode: "codextender", codexAvailability: "both" };
      await route.fulfill({ response: res, json: body.data ? { ...body, data: { ...body.data, ...patch } } : { ...body, ...patch } });
    });
    await open(page, "/settings/codex");
    await expect(page.getByTestId("settings-codextender-port-input")).toBeVisible();
    expect((await helpAboveControl(page)).offenders).toEqual([]);
  });

  test("on/off settings are switches at the end of their row, and the runtime choice is the shared segmented control", async ({ page }) => {
    for (const [url, testId] of [["/settings/reminder-mail", "reminder-mail-enabled"], ["/settings/terminal", "settings-terminal-gpu-checkbox"], ["/settings/standalone-view", "standalone-view-toggle"]]) {
      await open(page, url);
      const box = page.getByTestId(testId);
      const size = (await box.boundingBox())!;
      expect([Math.round(size.width), Math.round(size.height)], testId).toEqual([51, 31]);
      expect(size.x + size.width, `${testId} sits at the end of its row`).toBeGreaterThan(PHONE.width - 40);
    }
    await open(page, "/settings/codex");
    const group = page.getByRole("radiogroup", { name: "Runtime" });
    expect((await group.boundingBox())!.width).toBeGreaterThan(300);
    await group.getByRole("radio", { name: "Codex" }).click();
    await expect(group.getByRole("radio", { name: "Codex" })).toHaveAttribute("aria-checked", "true");
    await group.getByRole("radio", { name: "Claude" }).click();
    await expect(group.getByRole("radio", { name: "Claude" })).toHaveAttribute("aria-checked", "true");
  });

  test("a new task state keeps its row on screen and its dot follows the chosen colour", async ({ page }) => {
    await open(page, "/settings/task-states");
    await page.getByTestId("task-state-add").click();
    const row = page.locator('[data-testid^="task-state-row-new-"]');
    const dot = row.locator("> span").first();
    const before = await dot.evaluate((el) => getComputedStyle(el).backgroundColor);
    await row.locator("select").selectOption("red");
    await expect.poll(() => dot.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(before);
    await expect(row).toHaveCSS("border-top-width", "1px");
    expect(await overflow(page)).toEqual([]);
    await touchRules(page);
  });

  test("More names the versions and leads to Diagnostics and Settings, each with a way back", async ({ page }) => {
    await open(page, "/more");
    await expect(page.getByTestId("more-band")).toContainText("WebUI ");
    await touchRules(page);
    expect(await overflow(page)).toEqual([]);
    for (const [name, path] of [["Diagnostics", "/diagnostics"], ["Settings", "/settings"]]) {
      await page.getByTestId("more-page").getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL((u) => u.pathname === path);
      await page.getByRole("button", { name: "Back to More" }).click();
      await expect(page).toHaveURL((u) => u.pathname === "/more");
    }
  });

  test("Diagnostics puts each value at the right edge and fits the screen", async ({ page }) => {
    await open(page, "/diagnostics");
    await expect(page.getByTestId("cli-supported-badge")).toBeVisible();
    const gaps = await page.locator(".diag-row").evaluateAll((rows) =>
      rows.map((r) => r.getBoundingClientRect().right - r.querySelector("dd")!.getBoundingClientRect().right),
    );
    for (const gap of gaps) expect(gap).toBeCloseTo(16, 0);
    expect(await overflow(page)).toEqual([]);
    await touchRules(page);
    await endsAboveTabBar(page);
  });
});

test.describe("tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: TABLET });

  test("Settings shows every card on one page with touch sizes", async ({ page }) => {
    await open(page, "/settings");
    for (const [, , testId] of CARDS) await expect(page.getByTestId(testId)).toBeVisible();
    await expect(page.getByTestId("page-back")).toHaveCount(0);
    expect(await overflow(page)).toEqual([]);
    await touchRules(page);
  });

  test("Diagnostics and More fit with touch sizes", async ({ page }) => {
    for (const url of ["/diagnostics", "/more"]) {
      await open(page, url);
      expect(await overflow(page), url).toEqual([]);
      await touchRules(page);
    }
  });
});

test.describe("desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  test("Settings keeps every card on one page, also by a card address", async ({ page }) => {
    await open(page, "/settings/terminal");
    for (const [, , testId] of CARDS) await expect(page.getByTestId(testId)).toBeVisible();
    await expect(page.getByTestId("page-back")).toHaveCount(0);
    expect(await overflow(page)).toEqual([]);
    expect(await measure(page, "smallText(12)")).toEqual([]);
  });

  test("the keyboard reaches the task-state controls with a visible focus", async ({ page }) => {
    await open(page, "/settings");
    await page.getByTestId("task-state-add").focus();
    await page.keyboard.press("Enter");
    const name = page.locator('[data-testid^="task-state-label-new-"]');
    await name.fill("Waiting");
    await page.keyboard.press("Tab");
    await expect(page.locator('[data-testid^="task-state-color-new-"]')).toBeFocused();
    await expect(page.locator(":focus-visible")).toHaveCount(1);
  });
});
