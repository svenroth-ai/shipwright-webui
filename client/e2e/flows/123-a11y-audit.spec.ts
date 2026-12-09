/*
 * Spec 123 - accessibility audit (FR-01.38, mobile-app unit 13, iterate-2026-12-09-13-a11y-audit).
 *
 * axe-core on every screen and overlay at 390 and 820 (touch) and 1440 (mouse), plus a keyboard walk:
 * every control is reachable by Tab, every stop shows a focus ring and is inside the viewport.
 * Serious and critical findings fail the test. No axe rule is disabled; the only exclusion is the xterm
 * DOM (reason: XTERM_EXCLUSION_REASON in helpers/a11y-audit.ts). A11Y_REPORT=<file> appends the
 * summary of every run for the audit report (a file outside the repository).
 *
 * @covers FR-01.38
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { auditScreen, checkScreen, walkKeyboard } from "../helpers/a11y-audit";
import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject, type SeededProject, type SeededTask } from "../helpers/fixtures";
import { mockInbox } from "../helpers/inbox-fixture";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { seedTriageDevices } from "../helpers/triage-devices-fixture";

const LEADS_ROOT = guardedLeadsRoot();
const AT = "2026-12-02T10:00:00Z";

const SIZES = {
  "390": { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  "820": { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
  "1440": { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
} as const;
type Size = keyof typeof SIZES;

const EVENTS = [
  ["run-123-a", "03", "bug", "Fix the export", [], ""],
  ["run-123-b", "09", "feature", "A longer summary that wraps in a narrow logbook", ["FR-01.38"], "abc1234def"],
]
  .map(([id, day, intent, summary, frs, commit]) =>
    JSON.stringify({ type: "work_completed", adr_id: id, ts: `2026-07-${day}T12:00:00Z`, intent, change_type: intent, summary, commit, spec_impact: "none", affected_frs: frs, tests: { passed: 3, total: 3 } }),
  )
  .join("\n");

function seedLeads(): void {
  removeLeadsPath(LEADS_ROOT);
  mkdirSync(LEADS_ROOT, { recursive: true });
  const doc = JSON.parse(
    leadwrightStateJson({
      planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" },
      writer: { name: "Content writer", stage: "acts", reports_to: "planner" },
    }),
  );
  doc.outputs = { "out-1": { rev: 2, assistant: "planner", name: "Content plan, week 49", ref: "plans/week-49.md", status: "proposed", at: AT } };
  doc.items = { "item-1": { rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: "open" } };
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
}

interface Screen {
  name: string;
  url: string;
  ready: (page: Page) => Promise<void>;
  /** an overlay or a tab opened from the screen; the audit runs after it */
  open?: (page: Page, size: Size) => Promise<void>;
  /** a menu is open over the page: touch targets are measured on its items only */
  popup?: boolean;
}

const byId = (id: string) => (page: Page) => page.getByTestId(id).first().waitFor({ state: "visible", timeout: 20_000 });
const main = byId("main-scroll-container");

let project: SeededProject;
let extra: SeededProject[] = [];
let task: SeededTask;

const SCREENS = (): Screen[] => [
  { name: "board", url: "/", ready: main },
  {
    name: "board-create",
    url: "/",
    ready: main,
    open: async (page) => {
      const primary = page.getByTestId("create-menu-primary");
      if (await primary.isVisible()) await primary.click();
      else {
        await page.locator('[data-testid^="create-menu"]').first().click();
        await page.getByTestId("create-menu-item-new-task").press("Enter");
      }
      await page.getByRole("dialog").first().waitFor({ state: "visible", timeout: 10_000 });
    },
  },
  {
    name: "board-filter",
    url: "/",
    ready: main,
    open: async (page) => {
      // The filter sheet is the phone's control; tablet and desktop keep the toolbar menus.
      const trigger = page.getByTestId("phone-board-filter");
      test.skip(!(await trigger.isVisible()), "no filter sheet at this width");
      await trigger.click();
      await page.getByRole("dialog").first().waitFor({ state: "visible", timeout: 10_000 });
    },
  },
  {
    name: "task-mission",
    url: `/tasks/${"TASK"}`,
    ready: byId("task-detail-page"),
    // MissionSegmented / the phone task tabs are role=radio, not role=tab.
    open: async (page) => {
      const radio = page.getByTestId("mission-tab-mission");
      await radio.click({ timeout: 10_000 });
      await expect(radio).toHaveAttribute("aria-checked", "true");
      // The Mission view's own heading; the terminal pane is not on screen.
      await page.getByText(/where it stands/i).first().waitFor({ state: "visible", timeout: 10_000 });
    },
  },
  {
    name: "task-terminal",
    url: `/tasks/${"TASK"}`,
    ready: byId("task-detail-page"),
    open: async (page) => {
      // Phone and tablet: the Terminal radio; desktop: the "Files & Terminal" segment (also the default view).
      const phone = page.getByTestId("pane-tab-terminal");
      const radio = (await phone.isVisible()) ? phone : page.getByTestId("mission-tab-files");
      await radio.click({ timeout: 10_000 });
      await expect(radio).toHaveAttribute("aria-checked", "true");
    },
  },
  {
    name: "board-create-menu",
    url: "/",
    ready: main,
    popup: true,
    open: async (page) => {
      // Phone and tablet open the create sheet from the primary button; the caret menu is the desktop one.
      const caret = page.getByTestId("create-menu-caret");
      test.skip(!(await caret.isVisible()), "no caret menu at this width");
      await caret.click();
      await page.locator('[role=menuitem], [role=dialog]').first().waitFor({ state: "visible", timeout: 10_000 });
    },
  },
  {
    name: "board-project-switcher",
    url: "/",
    ready: main,
    popup: true,
    open: async (page) => {
      await page.getByTestId("project-filter-dropdown").first().click();
      await page.getByRole("menuitem").first().waitFor({ state: "visible", timeout: 10_000 });
    },
  },
  {
    name: "board-offline",
    url: "/",
    ready: main,
    open: async (page) => {
      await page.context().setOffline(true);
      await page.getByTestId("offline-banner").waitFor({ state: "visible", timeout: 10_000 });
    },
  },
  { name: "inbox", url: "/inbox", ready: main },
  { name: "triage", url: "/triage", ready: main },
  { name: "projects", url: "/projects", ready: main },
  { name: "ships-log", url: `/projects/${"PROJECT"}/log`, ready: byId("shipslog-entry-run-123-b") },
  { name: "org", url: "/org", ready: byId("org-lead-list") },
  { name: "assistant", url: "/org/assistants/planner", ready: byId("assistant-waiting") },
  { name: "last-night", url: "/org/inventory", ready: byId("lead-inventory-list") },
  { name: "new-assistant", url: "/org/new-lead", ready: byId("lead-setup-wizard") },
  { name: "settings", url: "/settings", ready: main },
  { name: "diagnostics", url: "/diagnostics", ready: main },
  { name: "more", url: "/more", ready: byId("more-page") },
  { name: "install-steps", url: "/settings/install-app", ready: main },
  // The other Settings sub-pages (phone: one page per card; the desktop shows them as sections of /settings/<id>).
  ...["reminder-mail", "task-states", "terminal", "standalone-view", "codex", "stack-profiles", "actions"].map(
    (id): Screen => ({ name: `settings-${id}`, url: `/settings/${id}`, ready: main }),
  ),
];

test.describe("accessibility audit", { tag: ["@FR-01.38"] }, () => {
  test.beforeEach(async ({ page, request }) => {
    seedLeads();
    project = await seedProject(request, {
      name: "Spec 123 harbour",
      adopted: true,
      files: {
        "shipwright_events.jsonl": EVENTS + "\n",
        ".shipwright/planning/01-adopted/spec.md": "# Spec\n",
      },
    });
    task = await seedTask(request, { title: "Spec 123 task", projectId: project.projectId, cwd: project.path, files: { "notes.md": "# Notes\n" } });
    extra = await seedTriageDevices(request);
    await setActiveProject(page, project.projectId);
  });
  test.afterEach(async ({ request }) => {
    await cleanupTaskCwd(request, task);
    await cleanupProject(request, project);
    for (const p of extra) await cleanupProject(request, p);
    removeLeadsPath(LEADS_ROOT);
  });

  for (const size of Object.keys(SIZES) as Size[]) {
    test.describe(`@${size}`, () => {
      test.use({ ...SIZES[size], contextOptions: { reducedMotion: "reduce" } }); // the primary user's everyday state
      for (const base of SCREENS()) {
        test(`${base.name} @${size}: axe finds nothing serious, every control is reachable with a visible focus`, async ({ page }) => {
          test.setTimeout(120_000);
          const url = base.url.replace("TASK", task.taskId).replace("PROJECT", project.projectId);
          await page.goto(url);
          await base.ready(page);
          await page.waitForLoadState("networkidle").catch(() => {});
          await base.open?.(page, size);
          await page.waitForTimeout(400);
          const walk = await checkScreen(page, base.name, size, SIZES[size].hasTouch, base.popup);
          // WCAG 2.1.2 (No Keyboard Trap), RECORDED FINDING, NOT FIXED: xterm sends Tab and Shift+Tab to the shell and the app
          // offers no other key that leaves the terminal, so there is no escape path. Controls after the terminal are
          // reached by Shift+Tab from the end of the page. This assertion pins the gap; it does not claim a fix.
          expect(walk.terminalTrap, "the terminal takes Tab for the shell and the app has no keyboard escape (WCAG 2.1.2 gap, see audit-report.md)").toBe(base.name === "task-terminal");
        });
      }
    });
  }

  test("an open dialog holds focus and Escape closes it", async ({ page }) => {
    await page.setViewportSize(SIZES["1440"].viewport);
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

  test.describe("install steps on an iPhone", () => {
    test.use({ ...SIZES["390"], userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
    test("the Install as app sheet passes axe and holds focus", async ({ page }) => {
      await page.goto("/more");
      await byId("more-page")(page);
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

  // Recorded finding (unit 13): after Escape the New task dialog leaves focus on the page, not on the button that opened it.
  // Kept as a fixme so the expectation stays written down; the fix belongs to a follow-up iterate.
  test.fixme("closing the create dialog returns focus to the control that opened it", async ({ page }) => {
    await page.setViewportSize(SIZES["1440"].viewport);
    await page.goto("/");
    await main(page);
    const trigger = page.getByTestId("create-menu-primary");
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").first().waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });

  for (const size of Object.keys(SIZES) as Size[]) {
    test.describe(`filled inbox and empty board @${size}`, () => {
      test.use({ ...SIZES[size], contextOptions: { reducedMotion: "reduce" } });
      test(`the inbox, with questions and reminders @${size}: axe and the keyboard walk`, async ({ page }) => {
        await mockInbox(page);
        await page.goto("/inbox");
        await main(page);
        await page.waitForLoadState("networkidle").catch(() => {});
        await checkScreen(page, "inbox-filled", size, SIZES[size].hasTouch);
      });

      test(`a board with no task @${size}: axe and the keyboard walk`, async ({ page, request }) => {
        const empty = await seedProject(request, { name: "Spec 123 empty", adopted: true });
        try {
          await setActiveProject(page, empty.projectId);
          await page.goto("/");
          await main(page);
          await page.waitForLoadState("networkidle").catch(() => {});
          await page.waitForTimeout(400);
          await checkScreen(page, "board-empty", size, SIZES[size].hasTouch);
        } finally {
          await cleanupProject(request, empty);
        }
      });
    });
  }
});
