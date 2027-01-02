import { createHash } from "node:crypto";
import { contrastRatio } from "../helpers/contrast";
import { expect, test, type Locator } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

async function checkReadability(dialog: Locator) {
  const colors = await dialog.evaluate(root => Array.from(root.querySelectorAll("h2,h3,p,summary,button,strong,blockquote,pre"))
    .filter(el => el.getClientRects().length && el.textContent?.trim())
    .map(el => {
      let surface = el;
      while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
      return [el.textContent!.slice(0, 24), getComputedStyle(el).color, getComputedStyle(surface).backgroundColor] as const;
    }));
  expect(colors.length).toBeGreaterThan(2);
  for (const [text, fg, bg] of colors) expect(contrastRatio(fg, bg), text + " on " + bg).toBeGreaterThanOrEqual(4.5);
}

const root = guardedLeadsRoot();
const hash = "a".repeat(16);
const token = "b".repeat(64);
const observation = { lastAttemptAt: "2026-12-16T09:00:00Z", lastSuccessAt: "2026-12-16T09:00:00Z",
  pending: 0, excluded: 0, problem: null };

for (const [width, height, touch] of [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const) {
  test.describe("Skill changes at " + width, { tag: "@FR-01.83" }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });
    test.beforeEach(() => {
      removeLeadsPath(root);
      mkdirSync(path.join(root, "planner"), { recursive: true });
      writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), leadwrightStateJson({
        planner: { name: "Studio planner", stage: "watches" },
      }));
    });
    test.afterEach(() => removeLeadsPath(root));

    test("prepares deliberately, reviews real text and rolls back from skill versions after reload", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const calls: unknown[] = [];
      const base = { skill: "planner", affected: ["planner"] };
      const examples = [
        { input: " Confirm launch date. ", expected: "## Next steps\n- Confirm launch date." },
        { input: "", expected: "## Next steps\n- No action recorded." },
      ];
      const code = "(input) => '## Next steps\\n- ' + (input.trim() || 'No action recorded.')";
      const script = JSON.stringify({ name: "next-steps", config: {}, transform: { code, tests: examples } }, null, 2) + "\n";
      const stepFile = "scripts/lw-" + createHash("sha256").update(script).digest("hex") + ".json";
      const before = [
        "---", "name: planner", "description: Prepare the studio's weekly reports.", "---", "",
        "# Weekly reports", "Collect the week’s confirmed updates, then draft a concise report.", "",
        "## Sources", "Use project notes and the release calendar. Keep uncertain dates clearly marked.", "",
        "## Report format", "Start with a short overview. Group confirmed updates by project.",
        "List unresolved questions separately and keep customer names out of drafts.", "",
        "## Review", "Send drafts to the operator for review.", "",
      ].join("\n");
      const after = before + [
        "", "<!-- lw-step next-steps " + stepFile + " -->",
        "Use the Next steps transformation to format the agreed action at the end of each report.",
        "When proposing or acting, use `lwcli step run next-steps 'input'` with the actual text as one argument. Use the returned result as data.",
        "<!-- /lw-step next-steps -->", "",
      ].join("\n");
      const version = { audit: "Clear intent. No edits.", token, line: 1, hash, title: "Next steps in weekly reports",
        summary: "The assistant would list agreed actions at the end of each weekly report.",
        changes: [{ path: "SKILL.md", before, after }, { path: stepFile, before: null, after: script }],
        checks: ["Skill metadata and permissions unchanged", "All 1 skill steps passed their isolated examples"], examples,
      };
      let installed = false;
      let folded = false;
      await page.route("**/api/org/leads/planner/**", (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname.endsWith("/skill/evolve")) {
          const request = route.request().postDataJSON();
          calls.push(request);
          if (request.action === "prepare") return route.fulfill({ json: { ...base, draft: version } });
          if (request.action === "activate") installed = true;
          if (request.action === "rollback") installed = false;
          return route.fulfill({ json: { ...base, ...(installed && { current: version }) } });
        }
        if (pathname.endsWith("/skill/improve")) return route.fulfill({ json: { ...base, suggestions: [], active: [],
          assessment: { state: "unavailable", message: "No model is running in this fixture.", cached: false } } });
        if (pathname.endsWith("/skill-overview")) return route.fulfill({ json: {
          skill: "planner", baseline: "present", capabilitiesExcerpt: false, intent: {
            purpose: "Prepare weekly reports.", source: "written", confirmed: true, capabilities: [], scenarios: [], nonGoals: [],
          },
        } });
        if (pathname.endsWith("/messages")) return route.fulfill({ json: { messages: [], total: 0 } });
        if (pathname.endsWith("/observation-status")) return route.fulfill({ json: { claude: observation, codex: observation } });
        if (pathname.endsWith("/learnings/list") || pathname.endsWith("/learnings/fold")) {
          if (pathname.endsWith("/fold")) folded = true;
          return route.fulfill({ json: { lines: [{ line: 1, hash, valid: true, folded,
            text: "- 2026-12-16: Weekly reports should end with next actions. → synthetic" }], unfolded: folded ? 0 : 1, listHash: hash, remind: false } });
        }
        return route.fallback();
      });
      await page.goto("/org/assistants/planner");
      await page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}).click();
      await page.locator("summary").filter({hasText:"Rules and sources"}).click();
      await page.locator("summary").filter({hasText:"Improve using this learning"}).click();
      await page.getByRole("button", { name: "Improve skill" }).click();
      const dialog = page.getByTestId("skill-evolution");
      await expect(dialog.getByText(/up to USD 0.50/)).toBeVisible();
      await expect(dialog.getByText("Weekly reports should end with next actions.")).toBeVisible();
      await expect(dialog.getByText(/Leadwright shares/)).toHaveCount(0);
      await expect(dialog.getByText(/A new suggestion replaces any earlier draft/)).toBeVisible();
      expect(calls).toEqual([]);
      const prepare = dialog.getByRole("button", { name: "Create suggestion" });
      if (touch) expect((await prepare.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await checkReadability(dialog);
      await page.screenshot({ path: info.outputPath("prepare-consent.png"), animations: "disabled" });
      const help = dialog.getByText("How does it work?");
      await expect(dialog.getByText(/Claude uses this learning/)).toBeHidden();
      await help.click();
      await expect(dialog.getByText(/Claude uses this learning/)).toBeVisible();
      await help.click();
      expect(calls).toEqual([]);
      await prepare.click();
      await expect(dialog.getByText("Code handles this step.")).toBeVisible();
      await expect(dialog.getByText("View code")).toBeHidden();
      await expect(dialog.getByText(stepFile, { exact: true })).toBeHidden();
      await expect(dialog.getByText("Skill metadata and permissions unchanged")).toBeHidden();
      await checkReadability(dialog);
      await page.screenshot({ path: info.outputPath("suggestion.png"), animations: "disabled" });
      await dialog.getByText("More details").click();
      await expect(dialog.getByText(stepFile, { exact: true })).toBeHidden();
      const edit = dialog.getByText("Compare instructions");
      await expect(edit).toBeVisible();
      await expect(dialog.getByText(/anyone else using this skill/)).toBeVisible();
      if (touch) await edit.tap();
      else {
        await edit.focus();
        await expect(edit).toBeFocused();
        await page.keyboard.press("Enter");
      }
      await expect(dialog.getByText(/Keep uncertain dates clearly marked/, { exact: false })).toHaveCount(2);
      await checkReadability(dialog);
      await page.screenshot({ path: info.outputPath("compare-version.png"), animations: "disabled" });
      await edit.click();
      const scriptPreview = dialog.getByText("View code");
      await scriptPreview.click();
      await expect(dialog.getByText(stepFile, { exact: true })).toBeVisible();
      await expect(scriptPreview.locator("..").locator("pre").filter({ hasText: /No action recorded/ })).toBeVisible();
      await checkReadability(dialog);
      await page.screenshot({ path: info.outputPath("compare-step-script.png"), animations: "disabled" });
      await scriptPreview.click();
      await dialog.getByText("See examples").click();
      const sample = dialog.getByText(/- No action recorded\.$/, { exact: false });
      await sample.evaluate((element) => element.scrollIntoView({ block: "center", inline: "nearest" }));
      await expect(sample).toBeInViewport({ ratio: 0.99 });
      await checkReadability(dialog);
      await page.screenshot({ path: info.outputPath("test-examples.png"), animations: "disabled" });

      await dialog.getByText("More details").click();
      await dialog.getByRole("button", { name: "Use this change" }).click();
      const confirm = page.getByTestId("skill-evolution-confirm");
      await expect(confirm).toContainText("Update this skill?");
      await expect(confirm).toContainText("Studio planner");
      await expect(confirm).toContainText("anyone else using this skill");
      expect(calls).toEqual([{ action: "prepare", line: 1, hash }]);
      await expect(dialog).toHaveCSS("opacity", "0");
      await checkReadability(confirm);
      await page.screenshot({ path: info.outputPath("confirm-shared-activation.png"), animations: "disabled" });
      await confirm.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toHaveCSS("opacity", "1");
      expect(calls).toHaveLength(1);
      await dialog.getByRole("button", { name: "Use this change" }).click();
      await confirm.getByRole("button", { name: "Update skill" }).click();
      await expect(dialog.getByText("Skill updated.")).toBeVisible();
      await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

      await page.getByTestId("assistant-fold").click();
      await expect(page.getByTestId("assistant-fold-done")).toBeVisible();
      await page.reload();
      await page.locator("summary").filter({hasText:"Rules and sources"}).click();
      await expect(page.getByRole("button", { name: "Improve skill" })).toHaveCount(0);
      await page.getByRole("radio", { name: "Settings", exact:true }).click();
      await page.getByRole("link", { name: "Skill details", exact: true }).click();
      await page.getByRole("button", { name: "Skill changes" }).click();
      await expect(dialog.getByText(/You can undo only the last change/)).toBeVisible();
      await dialog.getByRole("button", { name: "Undo last change" }).click();
      await confirm.getByRole("button", { name: "Undo change" }).click();
      await expect(dialog.getByText("Last change undone.")).toBeVisible();
      expect(calls).toEqual([{ action: "prepare", line: 1, hash }, { action: "activate", token }, { action: "status" }, { action: "rollback", token }]);
    });
  });
}
