/*
 * Spec 124 - keyboard-only checks (FR-01.38, mobile-app-polish unit 5, iterate-2026-12-15-5-keyboard).
 *
 * Spec 123 audits every screen; this one pins what only a keyboard user meets:
 *  - the terminal is no keyboard trap (WCAG 2.1.2): a skip link before it and one exit chord, Ctrl+Shift+.
 *  - every dropdown menu keeps the arrow keys inside it and passes axe while open (non-modal menus, one landmark layer)
 *  - an open dialog holds focus, and closing it returns focus to the control that opened it
 *  - a board card is exactly one Tab stop (its title link); Space lifts it, the arrow keys move it, Space drops it
 *  - the walk helper fails when no menu is open (negative test)
 *
 * @covers FR-01.38
 */
import { test, expect, type Page } from "@playwright/test";
import { expectArrowKeysStayInMenu, walkOpenMenu } from "../helpers/a11y-menu-walk";
import { auditScreen, runAxe } from "../helpers/a11y-audit";
import { walkKeyboard, TERMINAL_EXIT_CHORD } from "../helpers/a11y-keyboard-walk";
import { ACTIVE_PROJECT_STORAGE_KEY, cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject, type SeededProject, type SeededTask } from "../helpers/fixtures";
import { seedTriageDevices } from "../helpers/triage-devices-fixture";

const SIZES = {
  "390": { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  "820": { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
  "1440": { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
} as const;
type Size = keyof typeof SIZES;

const main = (page: Page) => page.getByTestId("main-scroll-container").first().waitFor({ state: "visible", timeout: 20_000 });

let project: SeededProject;
let extra: SeededProject[] = [];
let task: SeededTask;

test.describe("keyboard-only checks", { tag: ["@FR-01.38"] }, () => {
  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "Spec 124 harbour", adopted: true, files: { "shipwright_events.jsonl": "\n" } });
    task = await seedTask(request, { title: "Spec 124 task", projectId: project.projectId, cwd: project.path, files: { "notes.md": "# Notes\n" } });
    extra = await seedTriageDevices(request);
    await setActiveProject(page, project.projectId);
  });
  test.afterEach(async ({ request }) => {
    await cleanupTaskCwd(request, task);
    await cleanupProject(request, project);
    for (const p of extra) await cleanupProject(request, p);
  });

  for (const size of Object.keys(SIZES) as Size[]) {
    test.describe(`terminal @${size}`, () => {
      test.use({ ...SIZES[size], contextOptions: { reducedMotion: "reduce" } });

      test(`the skip link and the exit chord lead out of the terminal @${size}`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.goto(`/tasks/${task.taskId}`);
        await page.getByTestId("task-detail-page").waitFor({ state: "visible", timeout: 20_000 });
        const phone = page.getByTestId("pane-tab-terminal");
        const radio = (await phone.isVisible()) ? phone : page.getByTestId("mission-tab-files");
        await radio.click({ timeout: 10_000 });
        await expect(radio).toHaveAttribute("aria-checked", "true");
        const skip = page.getByTestId("terminal-skip-link");
        await expect(skip).toHaveCount(1);
        const inside = () => page.evaluate(() => !!document.activeElement?.closest('[data-testid="embedded-terminal"]'));
        // "past the terminal": on a control that follows it; on the phone and tablet layouts nothing follows the terminal,
        // so focus is released (Tab then restarts at the top of the page) rather than left inside it
        const after = () =>
          page.evaluate((strict) => {
            const el = document.activeElement;
            const term = document.querySelector('[data-testid="embedded-terminal"]');
            if (!term) return false;
            if (!el || el === document.body) return !strict;
            return !term.contains(el) && !!(term.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
          }, size === "1440");

        // 1. the skip link: reached by Tab, shows the chord in words, and moves focus past the terminal
        await skip.focus();
        await expect(skip).toBeVisible();
        await expect(skip).toContainText("Ctrl+Shift+.");
        await page.keyboard.press("Enter");
        await expect.poll(inside, { message: "focus left the terminal after the skip link" }).toBe(false);
        await expect.poll(after, { message: "focus is past the terminal after the skip link" }).toBe(true);

        // 2. the chord: from inside the terminal focus moves on to the next control, Tab stays the shell's
        await page.evaluate(() => (window as unknown as { __embeddedTerminal?: { focus(): void } }).__embeddedTerminal?.focus());
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".xterm")), { message: "terminal holds focus" }).toBe(true);
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => !!document.activeElement?.closest(".xterm")), "Tab still belongs to the shell").toBe(true);
        await page.keyboard.press(TERMINAL_EXIT_CHORD);
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".xterm")), { message: "the exit chord left the terminal" }).toBe(false);
        await expect.poll(after, { message: "the chord put focus past the terminal" }).toBe(true);
      });
    });
  }

  test.describe("menus @1440", () => {
    test.use({ ...SIZES["1440"], contextOptions: { reducedMotion: "reduce" } });
    const MENUS: Array<{ name: string; url: () => string; trigger: (p: Page) => ReturnType<Page["getByTestId"]>; allProjects?: boolean }> = [
      { name: "state filter", url: () => "/", trigger: (p) => p.getByTestId("board-task-state-filter-trigger") },
      { name: "list row menu", url: () => "/?view=list", trigger: (p) => p.getByTestId(`task-list-menu-${task.taskId}`) },
      { name: "plain project picker", url: () => "/", allProjects: true, trigger: (p) => p.getByTestId("plain-cascade-trigger") },
      { name: "all-projects create cascade", url: () => "/", allProjects: true, trigger: (p) => p.getByTestId("create-menu-cascade-trigger") },
      { name: "task card menu", url: () => "/", trigger: (p) => p.getByTestId(`task-card-menu-${task.taskId}`) },
      { name: "triage filter", url: () => "/triage", trigger: (p) => p.getByTestId("triage-filter-menu-trigger") },
      { name: "triage grouping", url: () => "/triage", trigger: (p) => p.getByTestId("triage-group-trigger") },
      { name: "ship's log create", url: () => `/projects/${project.projectId}/log`, trigger: (p) => p.getByTestId("shipslog-create-trigger") },
      { name: "task header menu", url: () => `/tasks/${task.taskId}`, trigger: (p) => p.getByTestId("task-detail-menu-trigger") },
    ];
    for (const m of MENUS) {
      test(`${m.name}: ArrowDown moves inside the open menu and axe finds nothing serious`, async ({ page }) => {
        if (m.allProjects) await page.addInitScript((k) => localStorage.removeItem(k), ACTIVE_PROJECT_STORAGE_KEY);
        await page.goto(m.url());
        await page.getByTestId("main-scroll-container").first().waitFor({ state: "visible", timeout: 20_000 }).catch(() => {});
        await page.waitForLoadState("networkidle").catch(() => {});
        const trigger = m.trigger(page).first();
        await expect(trigger, `${m.name}: trigger is on the page`).toBeVisible({ timeout: 15_000 });
        await trigger.focus();
        await page.keyboard.press("Enter");
        const summary = await (async () => {
          await expect.poll(() => page.locator("[role=menu] [role=menuitem], [role=menu] [role=menuitemradio], [role=menu] [role=menuitemcheckbox]").count()).toBeGreaterThan(0);
          return runAxe(page, `menu-${m.name}`, "1440");
        })();
        expect(summary.serious, `axe serious/critical with the ${m.name} open`).toEqual([]);
        expect(summary.lesser.filter((l) => l.startsWith("region ")), `${m.name}: the menu sits in a landmark`).toEqual([]);
        const walk = await walkOpenMenu(page);
        expect(walk.leftMenu, `${m.name}: ArrowDown stays inside the menu`).toEqual([]);
        expect(walk.stillOpen, `${m.name}: the menu is open after the walk`).toBe(true);
      });
    }

    test("the create menu and project switcher keep the arrow keys (non-modal menus)", async ({ page }) => {
      for (const id of ["create-menu-caret", "project-filter-dropdown"]) {
        await page.goto("/");
        await main(page);
        await page.waitForLoadState("networkidle").catch(() => {});
        await expectArrowKeysStayInMenu(page, id);
      }
    });

    test("walkOpenMenu fails when no menu is open (negative test)", async ({ page }) => {
      await page.goto("/");
      await main(page);
      await expect(walkOpenMenu(page)).rejects.toThrow(/no menu is open/);
    });
  });

  test.describe("dialogs and cards @1440", () => {
    test.use({ ...SIZES["1440"], contextOptions: { reducedMotion: "reduce" } });

    test("an open dialog holds focus and Escape closes it", async ({ page }) => {
      await page.goto("/");
      await main(page);
      const trigger = page.getByTestId("create-menu-primary");
      await trigger.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog").first();
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((d) => d.contains(document.activeElement)), "focus moves into the dialog on open").toBe(true);
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press("Tab");
        expect(await dialog.evaluate((d) => d.contains(document.activeElement)), `Tab ${i} stays inside the dialog`).toBe(true);
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    });

    test("closing the create dialog returns focus to the control that opened it", async ({ page }) => {
      await page.goto("/");
      await main(page);
      const trigger = page.getByTestId("create-menu-primary");
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("dialog").first().waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    });

    test("a dialog opened from a menu item returns focus to the menu's trigger, and its phase menu works by keyboard", async ({ page }) => {
      await page.goto("/");
      await main(page);
      const caret = page.getByTestId("create-menu-caret");
      await caret.focus();
      await page.keyboard.press("Enter");
      await page.getByTestId("create-menu-item-new-task").focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog").first();
      await dialog.waitFor({ state: "visible" });
      // the phase menu lives outside the dialog's DOM: the dialog's focus trap must let the arrow keys work in it
      const phase = page.getByTestId("new-issue-phase-select");
      await phase.focus();
      await page.keyboard.press("Enter");
      const menu = page.getByTestId("new-issue-phase-menu");
      await expect(menu).toBeVisible();
      await expect.poll(() => menu.evaluate((m) => m.contains(document.activeElement)), { message: "focus is on the phase menu" }).toBe(true);
      expect((await runAxe(page, "menu-phase", "1440")).serious, "axe serious/critical with the phase menu open").toEqual([]);
      await page.keyboard.press("ArrowDown");
      await expect.poll(() => menu.evaluate((m) => m.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Enter");
      await expect(menu).toHaveCount(0);
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(caret).toBeFocused();
    });

    test("a board card is exactly one Tab stop and Space lifts it, the arrow keys move it", async ({ page }) => {
      await page.goto("/");
      await main(page);
      await page.waitForLoadState("networkidle").catch(() => {});
      const card = page.getByTestId(`task-card-${task.taskId}`);
      await expect(card).toBeVisible();
      const link = page.getByTestId(`task-card-link-${task.taskId}`);
      // stops that belong to this card: its title link, its menu, its buttons; never a second one for the card itself
      const stops = await card.evaluate((c) => [...c.querySelectorAll<HTMLElement>("a[href], button, [tabindex]")].filter((e) => e.tabIndex >= 0 && !e.closest("[inert]")).map((e) => e.tagName.toLowerCase() + (e.getAttribute("data-testid") ?? "")));
      expect(stops.filter((s) => s.startsWith("a")), "one link in the card").toHaveLength(1);
      const wrapperStop = await page.getByTestId(`task-card-draggable-${task.taskId}`).evaluate((w) => w.tabIndex);
      expect(wrapperStop, "the drag wrapper takes no Tab stop").toBe(-1);
      await auditScreen(page, "board-cards", "1440"); // axe: no nested-interactive

      // Space lifts, ArrowRight moves over the next column, Space drops: the card changes column
      const col = () => page.locator(`[data-board-column] [data-testid="task-card-${task.taskId}"]`).evaluate((c) => c.closest("[data-board-column]")?.getAttribute("data-board-column"));
      const before = await col();
      await link.focus();
      await page.keyboard.press("Space");
      const announced = page.locator('[id^="DndLiveRegion"]');
      await expect(announced, "the card is lifted").toContainText(/droppable area backlog|picked up/i);
      // dnd-kit moves the lifted card 25px per press: press until it is over the next column
      for (let i = 0; i < 40 && !/in_progress/.test((await announced.textContent()) ?? ""); i++) await page.keyboard.press("ArrowRight");
      await expect(announced, "the card is over the next column").toContainText(/in_progress/);
      await page.keyboard.press("Space");
      await expect.poll(col, { message: "the card moved to another column with the keyboard" }).not.toBe(before);
    });

    test("Enter on a card's title link opens the task, and a click on the card body does too", async ({ page }) => {
      await page.goto("/");
      await main(page);
      await page.getByTestId(`task-card-link-${task.taskId}`).focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(new RegExp(`/tasks/${task.taskId}`));
      await page.goBack();
      await main(page);
      await page.getByTestId(`task-card-${task.taskId}`).click({ position: { x: 60, y: 60 } }); // the stretched link covers the card
      await expect(page).toHaveURL(new RegExp(`/tasks/${task.taskId}`));
    });

    test("the walk of the board still reaches every control", async ({ page }) => {
      await page.goto("/");
      await main(page);
      await page.waitForLoadState("networkidle").catch(() => {});
      const walk = await walkKeyboard(page);
      expect(walk.unreachable).toEqual([]);
      expect(walk.noRing).toEqual([]);
      expect(walk.terminalTrap).toBe(false);
    });
  });

  test.describe("moving a card by touch @1180", () => {
    test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: false, contextOptions: { reducedMotion: "reduce" } });
    test("a long press on the title, then a move to the next column, drops the card there", async ({ page }) => {
      await page.goto("/");
      await main(page);
      await page.waitForLoadState("networkidle").catch(() => {});
      const col = () => page.locator(`[data-board-column] [data-testid="task-card-${task.taskId}"]`).evaluate((c) => c.closest("[data-board-column]")?.getAttribute("data-board-column"));
      const before = await col();
      // the stretched title link covers the card: the finger lands on an <a>, which must still lift the card
      const from = await page.getByTestId(`task-card-link-${task.taskId}`).boundingBox();
      const to = await page.getByTestId("column-in-progress").boundingBox();
      if (!from || !to) throw new Error("touch drag: missing bounding box");
      const x = from.x + 20, y = from.y + from.height / 2, tx = to.x + to.width / 2, ty = to.y + 120;
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", px?: number, py?: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: px === undefined ? [] : [{ x: px, y: py! }] });
      await touch("touchStart", x, y);
      await page.waitForTimeout(350); // past the 200 ms press delay
      for (let i = 1; i <= 12; i++) await touch("touchMove", x + ((tx - x) * i) / 12, y + ((ty - y) * i) / 12);
      await touch("touchEnd");
      await expect.poll(col, { message: "the card moved to another column by touch" }).not.toBe(before);
      await expect(page).not.toHaveURL(new RegExp(`/tasks/${task.taskId}`)); // the drop is not a tap on the link
    });
  });

  test.describe("install steps on an iPhone", () => {
    test.use({ ...SIZES["390"], userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
    test("the Install as app sheet passes axe and holds focus", async ({ page }) => {
      await page.goto("/more");
      await page.getByTestId("more-page").first().waitFor({ state: "visible", timeout: 20_000 });
      await page.getByTestId("nav-row-install").click();
      const sheet = page.getByTestId("install-sheet");
      await expect(sheet).toBeVisible();
      await auditScreen(page, "install-sheet", "390");
      const walk = await walkKeyboard(page);
      expect(walk.noRing, "stops without a visible focus ring").toEqual([]);
      expect(walk.unreachable, "controls Tab does not reach").toEqual([]);
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        expect(await sheet.evaluate((d) => d.contains(document.activeElement)), `Tab ${i} stays inside the sheet`).toBe(true);
      }
    });
  });
});
