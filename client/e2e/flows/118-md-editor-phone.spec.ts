/*
 * Spec 118 — the Markdown editor on phone and tablet (FR-01.38,
 * iterate-2026-12-08-4-md-editor). A project file through /preview (file API
 * answered in the browser) and an assistant's SKILL.md through the Org page.
 *
 * 390x500 stands in for a phone with the soft keyboard open (Android shrinks the
 * viewport). iOS keeps the viewport and reports the keyboard through
 * visualViewport; that case is driven by setting what useKeyboardViewportFit
 * sets. The real iPhone is the owner's check.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { measure } from "../helpers/touch-measure";

const DOC = ["# Release notes", "", "A short paragraph.", "", "| a | b |", "| - | - |", "| 1 | 2 |", ""].join("\n");
const TOOLS = [
  "undo", "redo", "bold", "italic", "strike", "code", "h1", "h2", "h3", "bullet-list",
  "ordered-list", "task-list", "table", "image", "blockquote", "code-block", "hr", "link",
];

async function openEditor(page: Page): Promise<void> {
  await page.route("**/api/external/projects/**/file**", (route) =>
    route.fulfill({ contentType: "text/markdown; charset=utf-8", headers: { ETag: '"sha256:v1"' }, body: DOC }),
  );
  await page.goto("/preview?projectId=proj-x&path=docs/README.md");
  await page.getByTestId("smart-viewer-edit").click();
  await expect(page.getByTestId("md-editor-surface")).toContainText("A short paragraph.");
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

async function expectInside(locator: Locator, width: number, height: number): Promise<void> {
  const b = await box(locator);
  expect(b.x).toBeGreaterThanOrEqual(-0.5);
  expect(b.y).toBeGreaterThanOrEqual(-0.5);
  expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
  expect(b.y + b.height).toBeLessThanOrEqual(height + 0.5);
}

async function expectTouchBasics(page: Page): Promise<void> {
  expect(await measure(page, "smallText(12)")).toEqual([]);
  expect(await measure(page, "smallFields(16)")).toEqual([]);
  expect(await measure(page, "smallTargets(44)")).toEqual([]);
  const overflow = await page.getByTestId("markdown-editor-modal").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("phone 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  // @covers FR-01.38
  test("full screen; every formatting function in one row above the buttons", async ({ page }) => {
    await openEditor(page);
    const dialog = await box(page.getByTestId("markdown-editor-modal"));
    expect(dialog).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    await expect(page.getByRole("heading", { name: "Edit README.md" })).toBeVisible();

    const row = await box(page.getByTestId("md-editor-toolbar"));
    const text = await box(page.getByTestId("md-editor-surface"));
    const review = await box(page.getByTestId("md-editor-review"));
    expect(row.height).toBeLessThanOrEqual(56);
    expect(row.y).toBeGreaterThan(text.y);
    expect(row.y + row.height).toBeLessThan(review.y);
    expect(review.height).toBe(44); // one line, the shared button
    await expect(page.getByTestId("md-editor-review")).toHaveClass(/btn-primary/);
    expect(review.width).toBeCloseTo((await box(page.getByTestId("md-editor-cancel"))).width, 0);

    for (const id of TOOLS) {
      const button = page.getByTestId(`md-tb-${id}`);
      await button.scrollIntoViewIfNeeded();
      await expectInside(button, 390, 844);
      const b = await box(button);
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    await expectTouchBasics(page);
  });

  // @covers FR-01.38
  test("in a table the table row and its source panel are reachable too", async ({ page }) => {
    await openEditor(page);
    await page.getByTestId("md-editor-surface").locator("td").first().tap();
    const bar = page.getByTestId("md-editor-table-bar");
    await expect(bar).toBeVisible();
    // the table row sits above the main row, nearest the text
    expect((await box(bar)).y).toBeLessThan((await box(page.getByTestId("md-editor-toolbar"))).y);
    const source = page.getByTestId("md-tt-source");
    await source.scrollIntoViewIfNeeded();
    await source.tap();
    await expect(page.getByTestId("md-table-source-panel")).toBeVisible();
    await page.getByTestId("md-table-source-apply").scrollIntoViewIfNeeded();
    await expectInside(page.getByTestId("md-table-source-apply"), 390, 844);
    await expectInside(page.getByTestId("md-editor-review"), 390, 844);
    await expectTouchBasics(page);
  });

  // @covers FR-01.38
  test("turning the phone keeps the typed text", async ({ page }) => {
    await openEditor(page);
    await page.getByTestId("md-editor-surface").locator("p").first().tap();
    await page.keyboard.press("End");
    await page.keyboard.type(" Typed before turning.");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByTestId("md-editor-surface")).toContainText("Typed before turning.");
    await expectInside(page.getByTestId("md-editor-review"), 844, 390);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("md-editor-surface")).toContainText("Typed before turning.");
  });

  // @covers FR-01.38
  test("a toolbar tap formats the selection and keeps the focus in the text", async ({ page }) => {
    await openEditor(page);
    const paragraph = page.getByTestId("md-editor-surface").locator("p").first();
    await paragraph.tap();
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+End");
    await page.getByTestId("md-tb-bold").tap();
    await expect(paragraph.locator("strong")).toHaveText("A short paragraph.");
    await expect(page.getByTestId("md-editor-surface")).toBeFocused();
  });

  // @covers FR-01.38
  test("keyboard reported by the visual viewport: toolbar, the button and Save stay above it", async ({ page }) => {
    await openEditor(page);
    await page.getByTestId("md-editor-surface").locator("p").first().tap();
    await page.keyboard.type("x");
    // what iOS does: only the visual viewport shrinks; the app's hook picks it up
    await page.evaluate(() => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, "height", { configurable: true, get: () => 500 });
      vv.dispatchEvent(new Event("resize"));
    });
    await expect(page.locator("html")).toHaveAttribute("data-kbd-open", "");
    expect((await box(page.getByTestId("markdown-editor-modal"))).height).toBe(500);
    await expectInside(page.getByTestId("md-editor-toolbar"), 390, 500);
    await expectInside(page.getByTestId("md-editor-review"), 390, 500);
    await expect(page.getByTestId("md-editor-uncommitted-note")).toBeVisible();
    await page.getByTestId("md-editor-review").tap();
    await expectInside(page.getByTestId("md-editor-save"), 390, 500);
  });
});

test.describe("phone held sideways, 844x390", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // @covers FR-01.38
  test("full screen; with the keyboard up the text, the formatting row and the button remain", async ({ page }) => {
    await openEditor(page);
    expect(await box(page.getByTestId("markdown-editor-modal"))).toEqual({ x: 0, y: 0, width: 844, height: 390 });
    await expect(page.getByRole("heading", { name: "Edit README.md" })).toBeVisible();
    await expectInside(page.getByTestId("md-editor-toolbar"), 844, 390);
    await expectTouchBasics(page);
    await page.getByTestId("md-editor-surface").locator("p").first().tap();
    await page.evaluate(() => {
      const root = document.documentElement;
      root.style.setProperty("--app-vh", "180px");
      root.style.setProperty("--app-top", "0px");
      root.setAttribute("data-kbd-open", "");
    });
    await expectInside(page.getByTestId("md-editor-toolbar"), 844, 180);
    await expectInside(page.getByTestId("md-editor-review"), 844, 180);
    expect((await box(page.getByTestId("md-editor-surface").locator("p").first())).y).toBeLessThan(80);
  });
});

test.describe("phone with the keyboard open, 390x500", () => {
  test.use({ viewport: { width: 390, height: 500 }, hasTouch: true, isMobile: true });

  // @covers FR-01.38
  test("toolbar, the review button and Save are inside the visible viewport", async ({ page }) => {
    await openEditor(page);
    await expectInside(page.getByTestId("md-editor-toolbar"), 390, 500);
    await expectInside(page.getByTestId("md-editor-review"), 390, 500);
    // the text keeps a usable height
    expect((await box(page.getByTestId("md-editor-surface").locator(".."))).height).toBeGreaterThan(100);
    await page.getByTestId("md-editor-surface").locator("p").first().tap();
    await page.keyboard.type("x");
    await page.getByTestId("md-editor-review").tap();
    await expectInside(page.getByTestId("md-editor-save"), 390, 500);
    await expectInside(page.getByTestId("md-editor-back"), 390, 500);

    // a refused save adds a second notice: the buttons still fit
    await page.route("**/api/external/projects/**/file**", (route) =>
      route.fulfill({ status: 409, json: { error: "fingerprint_mismatch", currentFingerprint: "sha256:disk" } }),
    );
    await page.getByTestId("md-editor-save").tap();
    await expect(page.getByTestId("md-editor-conflict")).toBeVisible();
    await expectInside(page.getByTestId("md-editor-reload"), 390, 500);
    await expectInside(page.getByTestId("md-editor-toolbar"), 390, 500);
  });
});

for (const size of [{ width: 820, height: 1180 }, { width: 1180, height: 820 }]) {
  test.describe(`tablet ${size.width}x${size.height}`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    // @covers FR-01.38
    test(`${size.width}px: the desktop dialog with finger sizes, also with the keyboard open`, async ({ page }) => {
      await openEditor(page);
      const dialog = await box(page.getByTestId("markdown-editor-modal"));
      expect(dialog.width).toBeLessThan(size.width);
      await expect(page.getByRole("heading", { name: "docs/README.md" })).toBeVisible();
      expect((await box(page.getByTestId("md-editor-toolbar"))).y).toBeLessThan(
        (await box(page.getByTestId("md-editor-surface"))).y,
      );
      await expectTouchBasics(page);

      await page.evaluate(() => {
        const root = document.documentElement;
        root.style.setProperty("--app-vh", "420px");
        root.style.setProperty("--app-top", "0px");
        root.setAttribute("data-kbd-open", "");
      });
      await expectInside(page.getByTestId("md-editor-toolbar"), size.width, 420);
      await expectInside(page.getByTestId("md-editor-review"), size.width, 420);
    });
  });
}

test.describe("desktop 1440x900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  // @covers FR-01.38
  test("the dialog keeps its arrangement and sizes", async ({ page }) => {
    await openEditor(page);
    const dialog = await box(page.getByTestId("markdown-editor-modal"));
    expect(dialog.width).toBe(1100);
    expect(dialog.height).toBe(810);
    await expect(page.getByRole("heading", { name: "docs/README.md" })).toBeVisible();
    expect((await box(page.getByTestId("md-editor-toolbar"))).y).toBeLessThan(
      (await box(page.getByTestId("md-editor-surface"))).y,
    );
    expect((await box(page.getByTestId("md-tb-bold"))).height).toBe(28);
    expect((await box(page.getByTestId("md-editor-review"))).height).toBeLessThan(32);
  });

  // @covers FR-01.38
  test("a narrow window with a mouse keeps the dialog", async ({ page }) => {
    await page.setViewportSize({ width: 500, height: 800 });
    await openEditor(page);
    expect((await box(page.getByTestId("markdown-editor-modal"))).width).toBeLessThan(500);
    await expect(page.getByRole("heading", { name: "docs/README.md" })).toBeVisible();
  });
});

test.describe("assistant SKILL.md on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const LEADS_ROOT = guardedLeadsRoot();

  test.beforeEach(async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    mkdirSync(LEADS_ROOT, { recursive: true });
    writeFileSync(
      path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE),
      leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" } }),
      "utf8",
    );
    await page.route("**/api/org/leads/planner/skill", (route) =>
      route.fulfill({ json: { skill: "planner", text: "# Content planner\n\nRead the backlog first.\n", hash: "a".repeat(64) } }),
    );
    await page.route("**/api/org/leads/planner/learnings/list", (route) =>
      route.fulfill({
        json: { lines: [{ line: 1, text: "Name the owner of every topic.", hash: "h", folded: false, valid: true }], unfolded: 1, listHash: "l", remind: false },
      }),
    );
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.38
  test("full screen, learnings under the text, buttons reachable with the keyboard height", async ({ page }) => {
    await page.goto("/org/assistants/planner");
    await page.getByRole("button",{name:"View skill",exact:true}).click();
    await page.getByTestId("assistant-skillmd-edit").click();
    await expect(page.getByTestId("md-editor-raw")).toHaveValue(/Content planner/);
    expect(await box(page.getByTestId("markdown-editor-modal"))).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    await expect(page.getByRole("heading", { name: "Edit SKILL.md" })).toBeVisible();
    await expect(page.getByTestId("skill-learning-line")).toBeVisible();
    await expectTouchBasics(page);
    await page.setViewportSize({ width: 390, height: 500 });
    await expectInside(page.getByTestId("md-editor-review"), 390, 500);
    expect((await box(page.getByTestId("md-editor-raw"))).height).toBeGreaterThanOrEqual(96);
  });
});
