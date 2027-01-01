/*
 * Spec 117 — Settings, Diagnostics and More (FR-01.38, campaign mobile-app unit 9).
 *
 * Phone: Settings is a list that opens one card per page, left again with the back
 * arrow; every control sits below its help text; 16px fields; Diagnostics and
 * More fit the width. Tablet and desktop show the same list as a side navigation
 * beside the chosen card. The list is grouped "General" and "Clients", each
 * group's heading on the page above its white list.
 */
import { test, expect } from "@playwright/test";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { measure } from "../helpers/touch-measure";
import { endsAboveTabBar, helpAboveControl, open, overflow, touchRules } from "../helpers/settings-measure";
import { touchOf } from "../helpers/touch-area";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1440, height: 900 };

const CARDS: Array<[id: string, name: string, testId: string]> = [
  ["reminder-mail", "Reminder mail", "settings-reminder-mail"],
  ["task-states", "Task states", "task-states-card"],
  ["terminal", "Terminal", "settings-terminal"],
  ["standalone-view", "Standalone view", "standalone-view-card"],
  ["stack-profiles", "Stack profiles", "settings-stack-profiles"],
  ["actions", "Configure actions", "settings-configure-actions"],
  ["dictation", "Dictation", "settings-dictation"],
  ["leadwright", "Leadwright", "settings-leadwright"],
  ["clients", "Clients", "settings-clients"],
  ["claude", "Claude", "settings-claude"],
  ["codex", "Codex", "settings-codex"],
];

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "117-settings");
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

test.describe("phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test("every desktop settings card opens on its own page and Back returns to the list", async ({ page }) => {
    await open(page, "/settings");
    const list = page.getByTestId("settings-card-area");
    await expect(list.getByRole("heading")).toHaveText(["General", "Clients"]);
    await expect(list.getByRole("link")).toHaveCount(CARDS.length);
    for (const [id, name, testId] of CARDS) {
      await list.getByRole("link", { name: new RegExp(`^${name}`) }).click();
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
    await list.getByRole("link", { name: /^Terminal/ }).click();
    await page.goBack();
    await expect(list).toBeVisible();
  });

  test("on each card page: controls below their help, 16px fields, 44px targets, nothing wider than the screen", async ({ page }) => {
    let pairs = 0;
    // Dictation lays its labels around the fields (no help/control pair to measure).
    for (const [id, , testId] of CARDS.filter(([card]) => card !== "dictation")) {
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
    await expect(page.getByTestId("settings-side-nav")).toBeVisible();
    await expect(page.getByTestId("settings-reminder-mail")).toBeVisible();
    await expect(page.locator("#reminder-mail-recipient")).toHaveValue("typed@example.test");
    await page.setViewportSize(PHONE);
    await expect(page.getByTestId("settings-side-nav")).toHaveCount(0);
    await expect(page.locator("#reminder-mail-recipient")).toHaveValue("typed@example.test");
  });

  test("typing on a landscape phone survives turning upright and back", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page, "/settings");
    await page.locator("#reminder-mail-recipient").fill("typed@example.test");
    await page.getByTestId("settings-nav-task-states").click();
    await page.getByTestId("task-state-add").click();
    await page.locator('[data-testid^="task-state-label-new-"]').fill("Waiting on client");
    await page.setViewportSize(PHONE);
    // upright, the address names one card: that card has its own page, the others are out of sight
    await expect(page.getByTestId("settings-header").getByRole("heading")).toHaveText("Task states");
    for (const [id, , testId] of CARDS) if (id !== "task-states") await expect(page.getByTestId(testId)).toBeHidden();
    await expect(page.locator("#reminder-mail-recipient")).toBeHidden();
    expect(await overflow(page)).toEqual([]);
    await touchRules(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator("#reminder-mail-recipient")).toHaveValue("typed@example.test");
    await expect(page.locator('[data-testid^="task-state-label-new-"]')).toHaveValue("Waiting on client");
  });

  test("touching the GPU help does not flip the setting, and the help describes the switch", async ({ page }) => {
    await open(page, "/settings/terminal");
    const box = page.getByTestId("settings-terminal-gpu-checkbox");
    await page.locator('[data-settings-help="settings-terminal-gpu-checkbox"]').tap();
    await expect(box).not.toBeChecked();
    await expect(box).toHaveAccessibleName("Use GPU acceleration");
    await expect(box).toHaveAccessibleDescription(/Off by default/);
  });

  test("in forced colours the switch keeps a drawn track and knob", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await open(page, "/settings/terminal");
    const look = await page.getByTestId("settings-terminal-gpu-checkbox").evaluate((el) => ({
      border: getComputedStyle(el).borderTopWidth,
      track: getComputedStyle(el).backgroundColor,
      knob: getComputedStyle(el, "::before").backgroundColor,
    }));
    expect(look.border).toBe("1px");
    expect(look.knob).not.toBe(look.track);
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
    await open(page, "/settings/clients");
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
      await page.getByTestId("more-page").getByRole("link", { name: new RegExp(`^${name}`) }).click();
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

  test("buttons react at touch height, drop-downs have the chevron and the active segment stands out", async ({ page }) => {
    await open(page, "/settings/task-states");
    await page.getByTestId("task-state-add").click();
    const drawn = [page.getByTestId("task-state-add"), page.getByRole("button", { name: "Move up" }).first()];
    for (const button of drawn) expect((await touchOf(button)).areaH).toBeGreaterThanOrEqual(44);
    await open(page, "/settings/stack-profiles");
    expect((await touchOf(page.getByTestId("stack-profiles-create-btn"))).areaH).toBeGreaterThanOrEqual(44);
    await open(page, "/settings/claude");
    const select = page.getByTestId("settings-terminal-appearance-select");
    await expect(select).toHaveCSS("appearance", "none");
    await expect(select).toHaveCSS("background-image", /svg/);
    await open(page, "/settings/clients");
    const group = page.getByRole("radiogroup", { name: "Runtime" });
    await expect(group).toHaveCSS("background-color", "rgb(231, 229, 228)");
    await expect(group.getByRole("radio", { checked: true })).toHaveCSS("font-weight", "600");
    await expect(group.getByRole("radio", { checked: true })).toHaveCSS("font-size", "13px"); // touch-tablet.css
    await expect(group.getByRole("radio", { checked: false })).toHaveCSS("color", "rgb(68, 64, 60)");
    await open(page, "/settings/actions");
    await expect(page.locator(".actions-state").first()).toHaveCSS("color", "rgb(68, 64, 60)");
  });

  test("Settings shows a side navigation and one card at a time with touch sizes", async ({ page }) => {
    await open(page, "/settings");
    const nav = page.getByTestId("settings-side-nav");
    await expect(nav.getByRole("link")).toHaveCount(CARDS.length);
    await expect(page.getByTestId("settings-reminder-mail")).toBeVisible();
    for (const [id, , testId] of CARDS) {
      await open(page, `/settings/${id}`);
      await expect(page.getByTestId(testId)).toBeVisible();
      await expect(page.getByTestId(`settings-nav-${id}`)).toHaveAttribute("aria-current", "page");
      await expect(page.getByTestId("page-back")).toHaveCount(0);
      expect(await overflow(page), id).toEqual([]);
      await touchRules(page);
    }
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

  test("Settings lists the sections beside the chosen card, also by a card address", async ({ page }) => {
    await open(page, "/settings/terminal");
    await expect(page.getByTestId("settings-side-nav").getByRole("link")).toHaveCount(CARDS.length);
    // The list sits on a solid surface, not bare on the photo (the on-photo reset only fixes tokens).
    const surface = await page.getByTestId("settings-side-nav").locator("ul").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(surface).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    for (const [id, , testId] of CARDS) {
      if (id === "terminal") await expect(page.getByTestId(testId)).toBeVisible();
      else await expect(page.getByTestId(testId)).toBeHidden();
    }
    await page.getByTestId("settings-nav-codex").click();
    await expect(page).toHaveURL((u) => u.pathname === "/settings/codex");
    await expect(page.getByTestId("settings-codex")).toBeVisible();
    await expect(page.getByTestId("settings-terminal")).toBeHidden();
    await expect(page.getByTestId("page-back")).toHaveCount(0);
    expect(await overflow(page)).toEqual([]);
    expect(await measure(page, "smallText(12)")).toEqual([]);
  });

  test("the keyboard reaches the task-state controls with a visible focus", async ({ page }) => {
    await open(page, "/settings/task-states");
    await page.getByTestId("task-state-add").focus();
    await page.keyboard.press("Enter");
    const name = page.locator('[data-testid^="task-state-label-new-"]');
    await name.fill("Waiting");
    await page.keyboard.press("Tab");
    await expect(page.locator('[data-testid^="task-state-color-new-"]')).toBeFocused();
    await expect(page.locator(":focus-visible")).toHaveCount(1);
  });
});
