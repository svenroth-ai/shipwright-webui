/*
 * Edit SKILL.md on the assistant page — real browser (FR-01.81). Runs through
 * the isolated stack: HOME is a fresh temp dir, so the leads folder, the
 * daemon config, the secrets and the skill folder are all this file's own.
 *
 * The first cases answer the three API calls in the browser, so they run
 * everywhere. The last one drives the real Leadwright CLI down to the bytes on
 * disk and runs only with SHIPWRIGHT_LEADWRIGHT_CHECKOUT set (the stack's
 * server inherits it).
 */
import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
const cli = checkout ? path.join(checkout, "bin", "leadwright.mjs") : "";

const SKILL_MD = [
  "---",
  "name: planner",
  'description: "Plans the week: topics, dates, owners."',
  "---",
  "",
  "# Content planner",
  "",
  "<!-- keep: the operator's note -->",
  "<instructions>Read the backlog first.</instructions>",
  "",
  "| Step  | Owner |",
  "|:------|------:|",
  "| draft |    me |",
  "",
  "```bash",
  "uv run plan.py --week 1",
  "```",
  "",
  "1. one",
  "   * sub",
  "",
].join("\r\n");

const HASH = "a".repeat(64);

function writeState() {
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(
    path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE),
    leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" } }),
    "utf8",
  );
}

async function mockApi(page: Page, writes: Array<Record<string, unknown>>, answer: () => { status: number; json: unknown }) {
  await page.route("**/api/org/leads/planner/skill", (route) => route.fulfill({ json: { skill: "planner", text: SKILL_MD, hash: HASH } }));
  await page.route("**/api/org/leads/planner/skill/write", (route) => {
    writes.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill(answer());
  });
  await page.route("**/api/org/leads/planner/learnings/list", (route) =>
    route.fulfill({
      json: { lines: [{ line: 1, text: "Name the owner of every topic.", hash: "h", folded: false, valid: true }], unfolded: 1, listHash: "l", remind: false },
    }),
  );
}

const SAVED = {
  status: 200,
  json: {
    hash: "b".repeat(64),
    changed: true,
    warnings: [{ code: "skill-shared", message: "shared", keys: [], assistants: ["writer"] }],
    check: { ran: false, reason: "skill-check-root-unset", findings: [], underControl: null, changedSinceControl: null, superseded: false },
  },
};

async function open(page: Page, loadTimeout = 5000) {
  await page.goto("/org/assistants/planner");
  await page.getByRole("button", {name:"View skill",exact:true}).click();
  await page.getByTestId("assistant-skillmd-edit").click();
  await expect(page.getByTestId("md-editor-raw")).toHaveValue(/Content planner/, { timeout: loadTimeout });
}

/** Type at the end of the heading line, with the keyboard. */
async function editHeading(page: Page) {
  await page.getByTestId("md-editor-raw").evaluate((el: HTMLTextAreaElement) => {
    const at = el.value.indexOf("# Content planner") + "# Content planner".length;
    el.focus();
    el.setSelectionRange(at, at);
  });
  await page.keyboard.type(" (weekly)");
}

test.describe("Edit SKILL.md (FR-01.81)", () => {
  test.beforeEach(() => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
  });
  /** The real-CLI case's own temp folder (skill folder and secrets). */
  let base = "";
  test.afterEach(() => {
    removeLeadsPath(LEADS_ROOT);
    if (base) rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    base = "";
  });

  // @covers FR-01.81
  test("plain text with the learnings beside it; review, save, and the result under the skill's name", async ({ page }) => {
    const writes: Array<Record<string, unknown>> = [];
    await mockApi(page, writes, () => SAVED);
    await open(page);
    await expect(page.getByTestId("skill-learning-line")).toContainText("Name the owner of every topic.");
    await page.getByTestId("md-editor-review").click();
    await expect(page.getByTestId("md-editor-save")).toBeDisabled();
    await page.getByTestId("md-editor-back").click();

    await editHeading(page);
    await page.screenshot({ path: test.info().outputPath("skill-editor.png") });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("markdown-editor-modal")).toBeVisible();
    await page.getByTestId("md-editor-review").click();
    await expect(page.getByTestId("markdown-diff-summary")).toHaveText("+1 / -1 lines");
    await page.getByTestId("md-editor-save").click();

    await expect(page.getByTestId("skill-saved")).toContainText("also the skill of writer");
    await expect(page.getByTestId("skill-saved")).toContainText("control checks are not set up");
    await expect(page.getByTestId("skill-saved")).toContainText("Nothing was committed");
    expect(writes).toEqual([{ skill: "planner", hash: HASH, text: SKILL_MD.replace("# Content planner", "# Content planner (weekly)") }]);
  });

  // @covers FR-01.81
  test("a file changed underneath keeps the draft and can be put back on the current text", async ({ page }) => {
    const current = { hash: "c".repeat(64), text: SKILL_MD.replace("1. one", "1. first") };
    const writes: Array<Record<string, unknown>> = [];
    await mockApi(page, writes, () => (writes.length === 1 ? { status: 412, json: { error: "conflict", current } } : SAVED));
    await open(page);
    await editHeading(page);
    await page.getByTestId("md-editor-review").click();
    await page.getByTestId("md-editor-save").click();
    await expect(page.getByTestId("md-editor-conflict")).toContainText("nothing was saved");
    await expect(page.getByTestId("md-editor-raw")).toHaveValue(/\(weekly\)/);
    await page.getByTestId("md-editor-reload").click();
    await expect(page.getByTestId("md-editor-raw")).toHaveValue(/1\. first/);
    await page.getByTestId("md-editor-draft-restore").click();
    await expect(page.getByTestId("md-editor-raw")).toHaveValue(/\(weekly\)/);
    await page.getByTestId("md-editor-review").click();
    await page.getByTestId("md-editor-save").click();
    await expect(page.getByTestId("skill-saved")).toBeVisible();
    expect(writes[1]?.hash).toBe(current.hash);
  });

  // @covers FR-01.81
  test("on a phone the learnings stack under the editor and the refusal is readable", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, [], () => ({
      status: 422,
      json: { error: "validation", reason: "skill-frontmatter-invalid", message: "the frontmatter is not valid YAML (BAD_INDENT at line 3)" },
    }));
    await open(page);
    const editor = await page.getByTestId("md-editor-raw").boundingBox();
    const learnings = await page.getByTestId("skill-learnings").boundingBox();
    expect(editor && learnings && learnings.y >= editor.y + editor.height - 1).toBeTruthy();
    await editHeading(page);
    await page.getByTestId("md-editor-review").click();
    await page.getByTestId("md-editor-save").click();
    await expect(page.getByTestId("md-editor-save-error")).toContainText("line 3");
    await expect(page.getByTestId("md-editor-save")).toBeVisible();
  });

  // @covers FR-01.81
  test("real Leadwright: saves and restores the original skill bytes", async ({ page }) => {
    // Native Windows ACL checks, contract checks and two CLI writes in this flow.
    test.setTimeout(180_000);
    test.skip(!cli || !existsSync(cli), "set SHIPWRIGHT_LEADWRIGHT_CHECKOUT to run against the real Leadwright CLI");
    // Outside the leads folder: Leadwright refuses a secrets folder inside it.
    base = mkdtempSync(path.join(tmpdir(), "sw-e2e-skill-"));
    const skills = path.join(base, "skills");
    const skillMd = path.join(skills, "planner", "SKILL.md");
    mkdirSync(path.dirname(skillMd), { recursive: true });
    writeFileSync(skillMd, `﻿${SKILL_MD}`, "utf8");
    const cfg = path.join(LEADS_ROOT, "daemon-config.json");
    writeFileSync(cfg, JSON.stringify({ leadsRoot: LEADS_ROOT, webuiBaseUrl: "http://127.0.0.1:9", secretsDir: path.join(base, "secrets"), skillRoots: [skills] }));
    execFileSync(process.execPath, [cli, "secrets", "init", "--config", cfg], {
      env: { ...process.env, LEADWRIGHT_LEADS_ROOT: LEADS_ROOT, LEADWRIGHT_DAEMON_CONFIG: cfg },
      windowsHide: true,
    });

    await open(page, 30_000);
    await editHeading(page);
    await page.getByTestId("md-editor-review").click();
    await page.getByTestId("md-editor-save").click();
    await expect(page.getByTestId("skill-saved")).toContainText("The skill file was saved.", { timeout: 90_000 });
    const expected = Buffer.from(`﻿${SKILL_MD.replace("# Content planner", "# Content planner (weekly)")}`, "utf8");
    expect(readFileSync(skillMd).equals(expected)).toBe(true);
    await expect(page.getByTestId("skill-saved")).toContainText(".leadwright-skill-backup-");
    await page.getByText("Skill backup", { exact: true }).click();
    await page.getByRole("button", { name: "Restore previous instructions" }).click({ timeout: 40_000 });
    await page.getByRole("button", { name: "Restore instructions", exact: true }).click();
    await expect(page.getByText("Previous instructions restored.")).toBeVisible({ timeout: 90_000 });
    expect(readFileSync(skillMd)).toEqual(Buffer.from("﻿" + SKILL_MD));
  });
});

for (const [width, height, touch] of [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const) {
  test.describe("Skill authoring at " + width, { tag: "@FR-01.81" }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });
    test.beforeEach(() => { removeLeadsPath(LEADS_ROOT); writeState(); });
    test.afterEach(() => removeLeadsPath(LEADS_ROOT));

    test("shows the private backup location and confirms a guarded restore", async ({ page }, info) => {
      const writes: Array<Record<string, unknown>> = [];
      const directory = "C:/Synthetic/Skills/.env.leadwright-skill-backup-example";
      await mockApi(page, writes, () => ({ ...SAVED, json: { ...SAVED.json, backupDirectory: directory } }));
      const restoreCalls: string[] = [];
      await page.route("**/api/org/leads/planner/skill/backup", (route) => {
        const request = route.request().postDataJSON() as { action: string; token?: string };
        if (request.action === "restore") restoreCalls.push(request.token ?? "");
        return route.fulfill({ json: { skill: "planner", affected: ["planner", "writer"], backupDirectory: directory,
          token: request.action === "status" && writes.length && !restoreCalls.length ? "b".repeat(64) : null } });
      });
      await open(page);
      await expect(page.getByRole("region", { name: "Skill backup" })).toContainText(directory);
      await editHeading(page);
      await page.getByTestId("md-editor-review").click();
      await page.getByTestId("md-editor-save").click();
      await expect(page.getByTestId("skill-saved")).toContainText(directory);
      await page.getByText("Skill backup", { exact: true }).click();
      await expect(page.getByRole("button", { name: "Restore previous instructions" })).toBeVisible();
      await page.screenshot({ path: info.outputPath("skill-backup-saved.png"), animations: "disabled" });
      await page.getByRole("button", { name: "Restore previous instructions" }).click();
      await expect(page.getByTestId("skill-backup-restore")).toContainText("every assistant");
      await page.screenshot({ path: info.outputPath("skill-backup-confirm.png"), animations: "disabled" });
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      expect(restoreCalls).toHaveLength(0);
      await page.getByRole("button", { name: "Restore previous instructions" }).click();
      await page.getByRole("button", { name: "Restore instructions", exact: true }).click();
      await expect(page.getByText("Previous instructions restored.")).toBeVisible();
      expect(restoreCalls).toEqual(["b".repeat(64)]);
    });

    test("adds optional formatting, previews and reviews exact instructions before save", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const writes: Array<Record<string, unknown>> = [];
      await mockApi(page, writes, () => SAVED);
      await open(page);
      const editor = page.getByTestId("markdown-editor-modal");
      const textarea = editor.getByRole("textbox");
      await expect(editor.getByText("Plain text is fine. Markdown is optional.")).toBeVisible();
      await textarea.evaluate((el: HTMLTextAreaElement) => {
        const start = el.value.indexOf("Content planner");
        el.setSelectionRange(start, start + "Content planner".length);
        el.scrollTop = 0;
      });
      const bold = editor.getByRole("button", { name: "Bold", exact: true });
      if (touch) {
        expect((await bold.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await bold.tap();
      } else {
        await bold.focus();
        await page.keyboard.press("Enter");
      }
      await expect(textarea).toHaveValue(/# \*\*Content planner\*\*/);
      expect(await textarea.evaluate((el: HTMLTextAreaElement) => el.scrollTop)).toBe(0);
      await page.screenshot({ path: info.outputPath("skill-editor.png"), animations: "disabled" });
      await editor.getByRole("button", { name: "Preview", exact: true }).click();
      await expect(editor.getByRole("heading", { name: "Content planner" })).toBeVisible();
      await expect(editor.getByRole("region", { name: "Skill instructions preview" })).not.toContainText("name: planner");
      await page.screenshot({ path: info.outputPath("skill-preview.png"), animations: "disabled" });
      await editor.getByRole("button", { name: "Back to writing" }).click();
      expect(await textarea.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe("Content planner");
      expect(writes).toHaveLength(0);
      if (width === 390) {
        await page.evaluate(() => {
          const viewport = window.visualViewport!;
          Object.defineProperty(viewport, "height", { configurable: true, get: () => 430 });
          viewport.dispatchEvent(new Event("resize"));
        });
        await expect(page.locator("html")).toHaveAttribute("data-kbd-open", "");
        await editor.getByRole("button", { name: "Writing help for Skill instructions" }).tap();
        await textarea.scrollIntoViewIfNeeded();
        const textBox = (await textarea.boundingBox())!;
        const reviewBox = (await editor.getByTestId("md-editor-review").boundingBox())!;
        expect(textBox.height).toBeGreaterThanOrEqual(96);
        expect(textBox.y + textBox.height).toBeLessThanOrEqual(reviewBox.y);
        expect(reviewBox.y + reviewBox.height).toBeLessThanOrEqual(430);
        await page.screenshot({ path: info.outputPath("skill-keyboard.png"), animations: "disabled" });
        await page.evaluate(() => {
          const viewport = window.visualViewport!;
          Reflect.deleteProperty(viewport, "height");
          viewport.dispatchEvent(new Event("resize"));
        });
      }
      await editor.getByTestId("md-editor-review").click();
      await expect(editor.getByTestId("markdown-diff-summary")).toHaveText("+1 / -1 lines");
      await editor.getByTestId("md-editor-save").click();
      await expect(editor).toBeHidden();
      expect(writes).toEqual([{ skill: "planner", hash: HASH, text: SKILL_MD.replace("# Content planner", "# **Content planner**") }]);
    });
  });
}
