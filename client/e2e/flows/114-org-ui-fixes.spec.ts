/*
 * Real-browser check of three UI fixes (FR-01.71, iterate-2026-12-07-org-ui-fixes): the assistant page keeps its
 * styles on a direct load, the Org title bar buttons are readable, and "Watched by" is a chip in the task's tab row
 * (phone: Info) that works by mouse, touch and keyboard.
 *
 * Runs through the isolated stack (production build, fresh temp HOME). `<leads>/leadwright.json` is this file's own
 * fixture. The stack runs no Leadwright CLI, so the watch route (read and change) is answered in the browser.
 *
 * SW_SHOT_DIR=<dir> additionally writes the review screenshots there (never inside the repository).
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { contrastRatio } from "../helpers/contrast";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { cleanupCwd, cleanupTask, makeTaskCwd } from "../helpers/task-fixture";

const LEADS_ROOT = guardedLeadsRoot();
const SHOTS = process.env.SW_SHOT_DIR;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const DESKTOP = { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false };

const CANDIDATES = [
  { id: "writer", name: "Content writer", stage: "acts", status: "active" },
  { id: "planner", name: "Content planner", stage: "proposes", status: "active" },
];

function seedLeadwright() {
  removeLeadsPath(LEADS_ROOT);
  mkdirSync(LEADS_ROOT, { recursive: true });
  const doc = leadwrightStateJson({
    planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" },
    writer: { name: "Content writer", stage: "acts", reports_to: "planner" },
  });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), doc, "utf8");
}

/** The watch route, answered in the browser and remembering what was set. */
async function fakeWatch(page: Page, { refuse = false } = {}) {
  const posted: (string | null)[] = [];
  let current: string | null = null;
  await page.route("**/api/org/tasks/*/watch", async (route) => {
    if (route.request().method() === "POST") {
      const next = (route.request().postDataJSON() as { assistant: string | null }).assistant;
      posted.push(next);
      if (refuse) return route.fulfill({ status: 404, json: { error: "not_found" } });
      current = next;
      return route.fulfill({ json: { taskId: "t", assistantId: current, changed: true } });
    }
    const who = CANDIDATES.find((c) => c.id === current) ?? null;
    return route.fulfill({
      json: { taskId: "t", assistantId: current, assistantName: who?.name ?? null, stage: who?.stage ?? null, at: null, candidates: CANDIDATES },
    });
  });
  return posted;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** Text colour against what is really behind it: every translucent layer is blended over the first opaque one. */
async function contrastOf(page: Page, testId: string): Promise<number> {
  const { fg, bg } = await page.getByTestId(testId).evaluate((el) => {
    const parse = (c: string): number[] => {
      const n = c.match(/[\d.]+/g)!.map(Number);
      return [n[0]!, n[1]!, n[2]!, n[3] ?? 1];
    };
    const over = (top: number[], base: number[]): number[] => [0, 1, 2].map((i) => top[i]! * top[3]! + base[i]! * (1 - top[3]!));
    const layers: number[][] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c[3] === 0) continue;
      layers.push(c);
      if (c[3] === 1) break;
    }
    if (layers[layers.length - 1]?.[3] !== 1) throw new Error("no opaque background behind the element");
    const bg = layers.reduceRight((base, layer) => over(layer, base), [0, 0, 0]);
    const rgb = (c: number[]) => `rgb(${c.slice(0, 3).map(Math.round).join(", ")})`;
    return { fg: rgb(over(parse(getComputedStyle(el).color), bg)), bg: rgb(bg) };
  });
  return contrastRatio(fg, bg);
}

const sheetStyles = (page: Page) =>
  page.getByTestId("assistant-page").locator(".org-panel, .org-panel-h, .org-card, .assistant-setting").evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      return `${el.className}|${s.display}|${s.padding}|${s.borderTopWidth}`;
    }),
  );

test.describe("org UI fixes", () => {
  test.beforeEach(seedLeadwright);
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("the assistant page looks the same on a direct load as after a Ship's Log visit", async ({ page }) => {
    await page.goto("/org/assistants/planner");
    await expect(page.getByTestId("assistant-doing-now")).toBeVisible();
    await expect.poll(() => page.locator(".org-panel-h").count()).toBeGreaterThan(2);
    await page.waitForLoadState("networkidle");
    const direct = await sheetStyles(page);
    const head = await page.locator(".org-panel").first().evaluate((el) => getComputedStyle(el).paddingLeft);
    expect(parseFloat(head)).toBeGreaterThan(8);

    await page.goto("/projects/none/log");
    await expect(page.getByTestId("ships-log-page")).toBeVisible();
    await page.evaluate(() => {
      history.pushState({}, "", "/org/assistants/planner");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(page.getByTestId("assistant-doing-now")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await sheetStyles(page)).toEqual(direct);
  });

  // @covers FR-01.71
  test("the three Org title bar buttons have at least 4.5:1 contrast, also hovered", async ({ page }) => {
    await page.goto("/org");
    await page.getByRole("radio",{name:"Activity",exact:true}).click();
    for (const id of ["org-activity-button", "org-inventory-link", "org-new-lead-button"]) {
      await expect(page.getByTestId(id)).toBeVisible();
      expect(await contrastOf(page, id), id).toBeGreaterThanOrEqual(4.5);
      const resting = await page.getByTestId(id).evaluate((el) => getComputedStyle(el).backgroundColor);
      await page.getByTestId(id).hover();
      await expect(page.getByTestId(id), `${id} has a hover state`).not.toHaveCSS("background-color", resting);
      expect(await contrastOf(page, id), `${id} hovered`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

test.describe("Watched by on the task page", () => {
  let cwd = "";
  let taskId = "";
  let projectId = "";
  test.beforeEach(async ({ request }) => {
    seedLeadwright();
    cwd = await makeTaskCwd();
    const project = await request.post("/api/projects", { data: { name: `watch-${Date.now()}`, path: cwd, profile: "default", status: "active" } });
    projectId = ((await project.json()) as { data: { id: string } }).data.id;
    const task = await request.post("/api/external/tasks", { data: { title: "Weekly plan", cwd, projectId } });
    taskId = ((await task.json()) as { task: { taskId: string } }).task.taskId;
  });
  test.afterEach(async ({ request }) => {
    await cleanupTask(request, taskId);
    await request.delete(`/api/projects/${projectId}`);
    await cleanupCwd(cwd);
    removeLeadsPath(LEADS_ROOT);
  });

  // @covers FR-01.71
  test("desktop: a chip in the tab row; choose and stop by mouse and by keyboard", async ({ page }) => {
    const posted = await fakeWatch(page);
    await page.goto(`/tasks/${taskId}`);
    const chip = page.getByTestId("mission-tabrow").getByTestId("task-watch-chip");
    await expect(chip).toHaveText("Watched by nobody");
    // The terminal takes the focus once when it connects; wait for that before driving the keyboard.
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toBeFocused({ timeout: 15_000 });
    await expect(page.getByTestId("task-watch-chip")).toHaveCount(1);
    expect(await contrastOf(page, "task-watch-chip")).toBeGreaterThanOrEqual(4.5);

    await chip.click();
    await page.getByTestId("task-watch-option-writer").click();
    await expect(chip).toHaveText("Watched by Content writer");
    await chip.click();
    await page.getByTestId("task-watch-none").click();
    await expect(chip).toHaveText("Watched by nobody");

    await chip.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("task-watch-none")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("task-watch-menu")).toHaveCount(0);
    await expect(chip).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("task-watch-option-writer")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(chip).toHaveText("Watched by Content writer");
    await expect(chip).toBeFocused();
    expect(posted).toEqual(["writer", null, "writer"]);
  });

  // @covers FR-01.71
  test("phone: the chip is in the Info view and works by touch", async ({ browser }) => {
    const context = await browser.newContext(PHONE);
    const page = await context.newPage();
    const posted = await fakeWatch(page);
    await page.goto(`/tasks/${taskId}`);
    await expect(page.getByTestId("phone-task-tabs")).toBeVisible();
    await expect(page.getByTestId("phone-task-tabs").getByTestId("task-watch-chip")).toHaveCount(0);
    await page.getByTestId("pane-tab-info").tap();
    const chip = page.locator('[data-testid="task-watch-chip"]:visible');
    await expect(chip).toHaveText("Watched by nobody");
    await chip.tap();
    await page.getByTestId("task-watch-option-planner").tap();
    await expect(chip).toHaveText("Watched by Content planner");
    await chip.tap();
    await page.getByTestId("task-watch-none").tap();
    await expect(chip).toHaveText("Watched by nobody");
    expect(posted).toEqual(["planner", null]);
    await context.close();
  });

  // @covers FR-01.71
  test("exactly one chip in the column and in the phone layout, and a refused change is said", async ({ page }) => {
    await fakeWatch(page, { refuse: true });
    // A narrow column layout is a landscape window; an upright one has the phone layout.
    await page.setViewportSize({ width: 900, height: 700 });
    await page.goto(`/tasks/${taskId}`);
    const inRow = page.getByTestId("mission-tabrow").getByTestId("task-watch-chip");
    await expect(inRow).toBeVisible();
    await inRow.click();
    await page.getByTestId("task-watch-option-writer").click();
    const alert = page.getByTestId("task-watch-change-error");
    await expect(alert).toContainText("does not know this task or assistant");
    await expect(alert).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 599, height: 900 });
    await expect(inRow).toHaveCount(0);
    await page.getByTestId("pane-tab-info").click();
    await expect(page.locator('[data-testid="task-watch-chip"]:visible')).toHaveCount(1);
    await expect(page.locator('[data-testid="task-watch-change-error"]:visible')).toHaveCount(1);
  });

  // @covers FR-01.71
  test("without Leadwright nothing is shown", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    const answered = page.waitForResponse((r) => r.url().endsWith("/watch"));
    await page.goto(`/tasks/${taskId}`);
    await answered;
    await expect(page.getByTestId("mission-tabrow")).toBeVisible();
    await expect(page.getByTestId("task-watch")).toHaveCount(0);
    await expect(page.getByTestId("task-watch-error")).toHaveCount(0);
  });

  // @covers FR-01.71
  test("review screenshots @review-shots", async ({ browser }) => {
    test.skip(!SHOTS, "SW_SHOT_DIR not set");
    for (const [size, options] of [["390", PHONE], ["1440", DESKTOP]] as const) await capture(browser, options, size, taskId);
  });
});

async function capture(browser: Browser, options: typeof PHONE | typeof DESKTOP, size: string, taskId: string) {
  const fresh = async (url: string, ready: string) => {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    await fakeWatch(page);
    await page.goto(url);
    await expect(page.getByTestId(ready).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    return { context, page };
  };
  for (const [url, ready, name] of [["/org/assistants/planner", "assistant-doing-now", "assistant"], ["/org", "org-new-lead-button", "org"]] as const) {
    const { context, page } = await fresh(url, ready);
    await shot(page, `${name}-${size}`);
    await context.close();
  }
  const { context, page } = await fresh(`/tasks/${taskId}`, size === "390" ? "phone-task-tabs" : "mission-tabrow");
  if (size === "390") await page.getByTestId("pane-tab-info").tap();
  const chip = page.locator('[data-testid="task-watch-chip"]:visible');
  await expect(chip).toBeVisible();
  await shot(page, `task-${size}-nobody`);
  await chip.click();
  await expect(page.getByTestId("task-watch-menu")).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, `task-${size}-menu`);
  await page.getByTestId("task-watch-option-writer").click();
  await expect(chip).toHaveText("Watched by Content writer");
  await page.waitForTimeout(400);
  await shot(page, `task-${size}-watched`);
  await context.close();
}
