import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const root = guardedLeadsRoot();
const hash = "a".repeat(16);
const token = "b".repeat(64);
const observation = { lastAttemptAt: "2026-12-16T09:00:00Z", lastSuccessAt: "2026-12-16T09:00:00Z",
  pending: 0, excluded: 0, problem: null };

for (const [width, height, touch] of [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const) {
  test.describe("Skill versions at " + width, { tag: "@FR-01.83" }, () => {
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
      const version = { token, line: 1, hash, title: "Explain what happens next",
        summary: "Add a short Next steps section to weekly reports.",
        changes: [{ path: "SKILL.md", before: "# Weekly reports\nSummarise the week.",
          after: "# Weekly reports\nSummarise the week and add Next steps." }],
        checks: ["Instructions passed the skill check."], examples: [{ input: "Review launch notes", expected: "Next steps: confirm the date." }],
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
      await page.getByRole("button", { name: "Prepare skill change" }).click();
      const dialog = page.getByTestId("skill-evolution");
      await expect(dialog.getByText(/up to USD 0.50/)).toBeVisible();
      expect(calls).toEqual([]);
      const prepare = dialog.getByRole("button", { name: "Prepare draft" });
      if (touch) expect((await prepare.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: info.outputPath("prepare-consent.png"), animations: "disabled" });
      await prepare.click();
      const edit = dialog.getByText("Edit SKILL.md");
      await expect(edit).toBeVisible();
      await expect(dialog.getByText(/Anyone outside this organization/)).toBeVisible();
      if (touch) await edit.tap();
      else {
        await edit.focus();
        await expect(edit).toBeFocused();
        await page.keyboard.press("Enter");
      }
      await expect(dialog.getByText(/Summarise the week and add/)).toBeVisible();
      await page.screenshot({ path: info.outputPath("compare-version.png"), animations: "disabled" });
      await dialog.getByText("Inspect test examples").click();
      const sample = dialog.getByText("Next steps: confirm the date.");
      await sample.scrollIntoViewIfNeeded();
      await expect(sample).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("test-examples.png"), animations: "disabled" });

      await dialog.getByRole("button", { name: "Review activation" }).click();
      const confirm = page.getByTestId("skill-evolution-confirm");
      await expect(confirm).toContainText("Studio planner");
      await expect(confirm).toContainText("other users of the same skill file");
      expect(calls).toEqual([{ action: "prepare", line: 1, hash }]);
      await page.screenshot({ path: info.outputPath("confirm-shared-activation.png"), animations: "disabled" });
      await confirm.getByRole("button", { name: "Activate skill" }).click();
      await expect(dialog.getByText("Skill version activated.")).toBeVisible();
      await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

      await page.getByTestId("assistant-fold").click();
      await expect(page.getByTestId("assistant-fold-done")).toBeVisible();
      await page.reload();
      await expect(page.getByRole("button", { name: "Prepare skill change" })).toHaveCount(0);
      await page.getByRole("button", { name: "Skill versions" }).click();
      await dialog.getByRole("button", { name: "Load current versions" }).click();
      await dialog.getByRole("button", { name: "Review rollback" }).click();
      await confirm.getByRole("button", { name: "Roll back skill" }).click();
      await expect(dialog.getByText("Previous skill version restored.")).toBeVisible();
      expect(calls).toEqual([{ action: "prepare", line: 1, hash }, { action: "activate", token }, { action: "status" }, { action: "rollback", token }]);
    });
  });
}
