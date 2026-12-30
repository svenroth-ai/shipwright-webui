/*
 * Fold learnings — real-browser smoke (FR-01.71, assistant-sessions WU 10).
 * Runs through the isolated stack (npm run test:e2e), which points HOME at a
 * fresh temp dir; `~/.claude/leads/leadwright.json` and the learnings file are
 * this file's own fixtures, seeded/removed per test — never the operator's
 * real leads.
 *
 * The isolated stack configures no Leadwright checkout, so the server answers
 * the list and fold POSTs with 503 leadwright_not_configured. The first test
 * proves that real path (the file read-only, Fold off with the reason); the
 * second answers the two CLI-backed POSTs in the browser to show the pending
 * state and the folded list in a real page. The CLI round trip itself is the
 * gated real-CLI test (server org-learnings.leadwright.test.ts).
 */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const LINES = ["- 2026-11-01: a post says what you gain → task-1", "- 2026-11-02: short hooks win → task-2", "- 2026-11-03: one call to action → task-3"];
const hashOf = (n: number) => String(n).repeat(16);

function writeState(withReminder: boolean) {
  const doc = JSON.parse(leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes" } }));
  if (withReminder) {
    doc.items = { "lf-planner": { rev: 1, kind: "learning_fold", assistant: "planner", ref: "learnings.md", at: "2026-12-01T08:00:00Z", state: "open" } };
  }
  mkdirSync(path.join(LEADS_ROOT, "planner"), { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
  writeFileSync(path.join(LEADS_ROOT, "planner", "learnings.md"), `${LINES.join("\n")}\n`, "utf8");
}

function listView(folded: boolean) {
  return {
    lines: LINES.map((text, i) => ({ line: i + 1, text, hash: hashOf(i + 1), folded, valid: true })),
    unfolded: folded ? 0 : LINES.length,
    listHash: folded ? "fedcba9876543210" : "0123456789abcdef",
    remind: false,
  };
}

test.describe("Fold learnings (assistant-sessions WU 10)", () => {
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("the Inbox reminds with a link to the assistant; without Leadwright's CLI the page shows the file read-only and Fold is off", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState(true);
    await page.goto("/inbox");
    const reminder = page.getByTestId("inbox-fold-reminder-planner");
    await expect(reminder).toContainText("Content planner has five or more learnings awaiting review");
    await page.getByTestId("inbox-fold-reminder-open-planner").click();
    await expect(page).toHaveURL(/\/org\/assistants\/planner\?tab=learning&review=confirmed$/);
    await expect(page.getByTestId("assistant-learned-list-error")).toContainText("not configured");
    await expect(page.getByText("short hooks win")).toBeVisible();
    await expect(page.getByTestId("assistant-fold")).toHaveCount(0);
  });

  for (const [width, height, touch] of [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const) {
    test.describe("Review at " + width, () => {
      test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });

      // @covers FR-01.71
      test("A long learning stays editable across a refusal and a smaller viewport", async ({ page }, info) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        removeLeadsPath(LEADS_ROOT);
        writeState(false);
        const list = listView(false);
        const words = "Explain the change and include an example for the audience. ".repeat(7).trim();
        list.lines[0].text = `- 2026-11-01: ${words} → task-1`;
        await page.route("**/api/org/leads/planner/learnings/list", route => route.fulfill({json:list}));
        await page.route("**/api/org/leads/planner/learnings/edit", route => {
          expect(route.request().postDataJSON()).toEqual({ line: 1, hash: hashOf(1), text: words + " Updated." });
          return route.fulfill({ status: 422, json: { error: "validation" } });
        });
        await page.goto("/org/assistants/planner?tab=learning");
        await page.locator(".assistant-confirmed-detail > summary").click();
        const edit = page.getByTestId("assistant-learned-edit-1");
        const input = page.getByTestId("assistant-learned-edit-input-1");
        const save = page.getByTestId("assistant-learned-save-1");
        const cancel = page.getByTestId("assistant-learned-cancel-1");
        await edit.click();
        await expect(input).toHaveValue(words);
        await expect(save).toBeInViewport({ratio:1});
        await input.focus();
        await expect(input).toHaveAccessibleName("Learning");
        await expect(input).toHaveCSS("font-size", "16px");
        expect((await input.boundingBox())!.height).toBeGreaterThan(150);
        await page.screenshot({ animations: "disabled", path: info.outputPath("learning-editor.png") });
        await input.fill(words + "\nUpdated.");
        if (width === 390) {
          await page.setViewportSize({width, height:440});
          await expect(save).toBeInViewport({ratio:1});
          await expect(cancel).toBeInViewport({ratio:1});
          await expect(input).toBeInViewport({ratio:1});
          await page.screenshot({ animations: "disabled", path: info.outputPath("learning-short.png") });
        }
        await save.click();
        await expect(page.getByTestId("assistant-line-error")).toContainText("did not accept");
        await expect(input).toHaveValue(words + "\nUpdated.");
        if (width === 390) await expect(page.getByTestId("learning-editor").getByRole("alert")).toBeInViewport();
        await page.screenshot({ animations: "disabled", path: info.outputPath("learning-error.png") });
        await cancel.click();
        await expect(input).toHaveCount(0);
        await edit.click();
        await expect(input).toHaveValue(words);
        await expect(page.getByTestId("learning-editor").getByRole("alert")).toHaveCount(0);
        await cancel.click();
      });

      // @covers FR-01.71
      test("Marking reviewed changes the list and explains where skill edits belong", async ({ page }, info) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        removeLeadsPath(LEADS_ROOT);
        writeState(true);
        await page.goto("/inbox");
        const reminder = page.getByTestId("inbox-fold-reminder-planner");
        await expect(reminder).toContainText("awaiting review");
        await reminder.screenshot({ path: info.outputPath("review-reminder.png"), animations: "disabled" });
        let folded = false;
        let release: () => void = () => {};
        const held = new Promise<void>((resolve) => (release = resolve));
        await page.route("**/api/org/leads/planner/learnings/list", (route) => route.fulfill({ json: listView(folded) }));
        await page.route("**/api/org/leads/planner/learnings/fold", async (route) => {
          expect(route.request().postDataJSON()).toEqual({ listHash: "0123456789abcdef" });
          await held;
          folded = true;
          await route.fulfill({ json: listView(true) });
        });
        await page.getByTestId("inbox-fold-reminder-open-planner").click();
        await expect(page.locator(".assistant-confirmed-detail")).toHaveAttribute("open", "");
        const learned = page.getByTestId("assistant-learned");
        await expect(learned.getByText("3 awaiting review")).toBeVisible();
        const fold = page.getByTestId("assistant-fold");
        await expect(fold).toHaveText("Mark as reviewed");
        await expect(learned.getByText(/Records your review without changing the skill or approving code/)).toBeVisible();
        if (touch) expect((await fold.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await learned.screenshot({ path: info.outputPath("awaiting-review.png"), animations: "disabled" });
        await fold.click();
        await expect(fold).toHaveText("Marking as reviewed…");
        await expect(fold).toHaveAttribute("aria-busy", "true");
        release();
        await expect(learned.getByText("all reviewed")).toBeVisible();
        await expect(fold).toHaveCount(0);
        await expect(page.getByTestId("assistant-learned-folded-3")).toBeVisible();
        await expect(page.getByTestId("assistant-fold-done")).toContainText("Marked 3 lines as reviewed");
        await expect(learned.getByText("short hooks win", { exact: true })).toBeVisible();
        await learned.screenshot({ path: info.outputPath("reviewed.png"), animations: "disabled" });
      });
    });
  }

  // @covers FR-01.71
  test("Edit sends the line, its fingerprint and only the new words; a stale Remove shows the lines as they are now (WU 14C)", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState(false);
    const sent: unknown[] = [];
    let lines = [...LINES];
    const view = () => ({ ...listView(false), lines: lines.map((text, i) => ({ line: i + 1, text, hash: hashOf(i + 1) + "", folded: false, valid: true })), unfolded: lines.length });
    await page.route("**/api/org/leads/planner/learnings/list", (route) => route.fulfill({ json: view() }));
    await page.route("**/api/org/leads/planner/learnings/edit", async (route) => {
      sent.push(route.request().postDataJSON());
      lines = [lines[0], "- 2026-11-02: short hooks win clearly → task-2", lines[2]];
      await route.fulfill({ json: view() });
    });
    await page.route("**/api/org/leads/planner/learnings/remove", async (route) => {
      sent.push(route.request().postDataJSON());
      // Another change moved the lines first: the answer is Leadwright's 412 with the lines as they are now.
      lines = [lines[0], lines[2]];
      await route.fulfill({ status: 412, json: { error: "conflict", current: { lines: lines.map((text, i) => ({ line: i + 1, text, hash: hashOf(i + 1), folded: false, valid: true })), unfolded: lines.length, listHash: "0123456789abcdef" } } });
    });
    await page.goto("/org/assistants/planner");
    await page.getByRole("radio", { name:/^Learning(?: \(\d+ new\))?$/ }).click();
    await page.locator(".assistant-confirmed-detail > summary").click();
    await page.getByTestId("assistant-learned-edit-2").click();
    await page.getByTestId("assistant-learned-edit-input-2").fill("short hooks win clearly");
    await page.getByTestId("assistant-learned-save-2").click();
    await expect(page.getByTestId("assistant-line-done")).toContainText("Saved line 2");
    await expect(page.getByTestId("assistant-learned-line-2")).toContainText("short hooks win clearly");
    expect(sent[0]).toEqual({ line: 2, hash: hashOf(2), text: "short hooks win clearly" });

    await page.getByTestId("assistant-learned-remove-1").click();
    await page.getByTestId("assistant-learned-remove-confirm-1").click();
    await expect(page.getByTestId("assistant-line-error")).toContainText("nothing was removed");
    expect(sent[1]).toEqual({ line: 1, hash: hashOf(1) });
    await expect(page.getByTestId("assistant-learned-line-3")).toHaveCount(0);
    await expect(page.getByTestId("assistant-learned-line-2")).toContainText("one call to action");
  });
});
