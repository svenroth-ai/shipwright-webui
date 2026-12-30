/*
 * Spec 118b — the Markdown editor on touch: asking before changed text is
 * discarded, the conflict message with little room, and the alignment of the
 * formatting rows (FR-01.38, iterate-2026-12-08-4-md-editor).
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const DOC = ["# Release notes", "", "A short paragraph.", "", "| a | b |", "| - | - |", "| 1 | 2 |", ""].join("\n");

async function openEditor(page: Page): Promise<void> {
  await page.route("**/api/external/projects/**/file**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ contentType: "text/markdown; charset=utf-8", headers: { ETag: '"sha256:v1"' }, body: DOC })
      : route.fulfill({ status: 409, json: { error: "fingerprint_mismatch", currentFingerprint: "sha256:disk" } }),
  );
  await page.goto("/preview?projectId=proj-x&path=docs/README.md");
  await page.getByTestId("smart-viewer-edit").click();
  await expect(page.getByTestId("md-editor-surface")).toContainText("A short paragraph.");
}

async function typeInText(page: Page): Promise<void> {
  await page.getByTestId("md-editor-surface").locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Added.");
}

const keyboardUp = (page: Page, height: number) =>
  page.evaluate((h) => {
    const root = document.documentElement;
    root.style.setProperty("--app-vh", `${h}px`);
    root.style.setProperty("--app-top", "0px");
    root.setAttribute("data-kbd-open", "");
  }, height);

async function bottom(page: Page, testId: string): Promise<number> {
  const b = (await page.getByTestId(testId).boundingBox())!;
  return b.y + b.height;
}

const modal = (page: Page) => page.getByTestId("markdown-editor-modal");
const question = (page: Page) => page.getByTestId("md-editor-discard");

test.describe("phone 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  // @covers FR-01.38
  test("unchanged text closes at once", async ({ page }) => {
    await openEditor(page);
    await page.getByTestId("md-editor-cancel").tap();
    await expect(modal(page)).toBeHidden();
  });

  // @covers FR-01.38
  test("changed text: Cancel, X and Escape ask first; Discard closes", async ({ page }) => {
    await openEditor(page);
    await typeInText(page);
    for (const leave of [
      () => page.getByTestId("md-editor-cancel").tap(),
      () => page.getByTestId("markdown-editor-close").tap(),
      () => page.keyboard.press("Escape"),
    ]) {
      await leave();
      await expect(question(page)).toBeVisible();
      for (const id of ["md-editor-discard-keep", "md-editor-discard-confirm"]) {
        expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      // a bottom sheet with its handle and close button
      await expect // after the slide-up
        .poll(async () => {
          const sheet = (await question(page).boundingBox())!;
          return Math.round(sheet.y + sheet.height);
        })
        .toBe(844);
      await expect(question(page).locator(".sw-sheet-grab")).toBeVisible();
      await expect(question(page).getByRole("button", { name: "Close" })).toBeVisible();
      await page.getByTestId("md-editor-discard-keep").tap();
      await expect(question(page)).toBeHidden();
      await expect(page.getByTestId("md-editor-surface")).toContainText("Added.");
    }
    await page.getByTestId("md-editor-cancel").tap();
    await page.getByTestId("md-editor-discard-confirm").tap();
    await expect(modal(page)).toBeHidden();
  });

  // @covers FR-01.38
  test("the table row's label starts where the text starts", async ({ page }) => {
    await openEditor(page);
    await page.getByTestId("md-editor-surface").locator("td").first().tap();
    const label = page.getByRole("toolbar", { name: "Table" }).locator("span").first();
    expect((await label.boundingBox())!.x).toBe(16);
  });
});

test.describe("phone held sideways, 844x390", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // @covers FR-01.38
  test("a conflict keeps its message while the keyboard is up", async ({ page }) => {
    await openEditor(page);
    await typeInText(page);
    await page.getByTestId("md-editor-review").tap();
    await page.getByTestId("md-editor-save").tap();
    await expect(page.getByTestId("md-editor-conflict")).toBeVisible();
    await keyboardUp(page, 180);
    await expect(page.getByTestId("md-editor-conflict")).toBeVisible();
    await expect(page.getByTestId("md-editor-uncommitted-note")).toBeHidden();
    expect((await page.getByTestId("md-editor-conflict").boundingBox())!.y).toBeLessThan(40);
    expect(await bottom(page, "md-editor-reload")).toBeLessThanOrEqual(180);
  });
});

for (const size of [{ width: 820, height: 1180 }, { width: 1180, height: 820 }]) {
  test.describe(`tablet ${size.width}x${size.height}`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    // @covers FR-01.38
    test(`${size.width}px: the text keeps its height under two notices and the keyboard`, async ({ page }) => {
      await openEditor(page);
      await typeInText(page);
      await page.getByTestId("md-editor-review").tap();
      await page.getByTestId("md-editor-save").tap();
      await expect(page.getByTestId("md-editor-conflict")).toBeVisible();
      await keyboardUp(page, 360);
      const text = (await modal(page).locator(".mde-body").boundingBox())!;
      expect(text.height).toBeGreaterThanOrEqual(96);
      expect(await bottom(page, "md-editor-reload")).toBeLessThanOrEqual(360);
    });

    // @covers FR-01.38
    test(`${size.width}px: no formatting line starts or ends with a divider, and a tap outside asks`, async ({ page }) => {
      await openEditor(page);
      const lonely = await page.getByTestId("md-editor-toolbar").evaluate((row) => {
        const middle = (el: Element) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
        const buttons = [...row.querySelectorAll("button")];
        return [...row.querySelectorAll<HTMLElement>("[data-divider]")].filter((line) => {
          if (getComputedStyle(line).visibility === "hidden") return false;
          const beside = buttons.filter((b) => Math.abs(middle(b) - middle(line)) < 8);
          const x = line.getBoundingClientRect().left;
          return !beside.some((b) => b.getBoundingClientRect().left < x) || !beside.some((b) => b.getBoundingClientRect().left > x);
        }).length;
      });
      expect(lonely).toBe(0);
      await typeInText(page);
      await page.mouse.click(4, 4);
      await expect(question(page)).toBeVisible();
      // the prototype's dialog: close in the title bar, buttons at their own width on the right
      await expect(question(page).getByRole("button", { name: "Close" })).toBeVisible();
      const card = (await question(page).boundingBox())!;
      const confirm = (await page.getByTestId("md-editor-discard-confirm").boundingBox())!;
      expect(confirm.width).toBeLessThan(card.width / 3);
      expect(Math.round(card.x + card.width - confirm.x - confirm.width)).toBe(20);
    });
  });
}

test.describe("desktop with a mouse", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  // @covers FR-01.38
  test("Cancel closes without asking, as before", async ({ page }) => {
    await openEditor(page);
    await typeInText(page);
    await page.getByTestId("md-editor-cancel").click();
    await expect(modal(page)).toBeHidden();
    await expect(question(page)).toHaveCount(0);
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
      route.fulfill({ json: { skill: "planner", text: "# Content planner\n", hash: "a".repeat(64) } }),
    );
    await page.route("**/api/org/leads/planner/learnings/list", (route) =>
      route.fulfill({ json: { lines: [], unfolded: 0, listHash: "l", remind: false } }),
    );
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.38
  test("raw text: Cancel asks first, and the learnings block shares the inset", async ({ page }) => {
    await page.goto("/org/assistants/planner");
    await page.getByRole("button",{name:"View skill",exact:true}).click();
    await page.getByTestId("assistant-skillmd-edit").click();
    await expect(page.getByTestId("md-editor-raw")).toHaveValue(/Content planner/);
    const field = (await page.getByTestId("md-editor-raw").boundingBox())!;
    const heading = (await page.getByTestId("skill-learnings").locator("h3").boundingBox())!;
    expect(heading.x).toBe(field.x);
    await page.getByTestId("md-editor-raw").fill("# Content planner\n\nChanged.\n");
    await page.getByTestId("md-editor-cancel").tap();
    await expect(question(page)).toBeVisible();
    await page.getByTestId("md-editor-discard-keep").tap();
    await expect(page.getByTestId("md-editor-raw")).toHaveValue(/Changed\./);
  });
});
