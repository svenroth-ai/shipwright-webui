import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { overflow } from "../helpers/settings-measure";

const root = guardedLeadsRoot();
const sizes = [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const;
const hash = "a".repeat(16);

for (const [width, height, touch] of sizes) {
  test.describe("Skill improvements at " + width, { tag: ["@FR-01.83", "@FR-01.73"] }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });
    test.beforeEach(() => {
      removeLeadsPath(root);
      mkdirSync(path.join(root, "planner"), { recursive: true });
      const state = JSON.parse(leadwrightStateJson({
        planner: { name: "Studio planner", stage: "watches" }, writer: { name: "Studio writer", stage: "watches" },
      }));
      state.assistants.planner.skill = state.assistants.writer.skill = "studio";
      writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), JSON.stringify(state));
    });
    test.afterEach(() => removeLeadsPath(root));

    test("keeps an unowned skill unchanged by default after its required check", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      let release!: () => void;
      const pending = new Promise<void>((resolve) => { release = resolve; });
      const writes: string[] = [];
      await page.route("**/api/org/assistants/**", async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname.endsWith("/skill-check")) {
          await pending;
          return route.fulfill({ json: { skill: "new-studio", durationMs: 3, underControl: false, changedSinceControl: false,
            intent: { purpose: "Write clear release notes.", source: "derived", confirmed: false, capabilities: [],
              scenarios: [{ id: "SCN-1", text: "When the release is ready" }], nonGoals: [] } } });
        }
        if (pathname.endsWith("/wake-options")) return route.fulfill({ json: { options: [] } });
        if (pathname.endsWith("/daemon")) return route.fulfill({ json: { status: "stopped" } });
        if (route.request().method() !== "GET") {
          writes.push(pathname);
          return route.fulfill({ status: 500 });
        }
        return route.fallback();
      });
      await page.route("**/api/org/assistants", (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        writes.push("create");
        expect(route.request().postDataJSON()).toMatchObject({ id: "editor", record: { skill: "new-studio" } });
        return route.fulfill({ json: { id: "editor", name: "Editor", status: "active", stage: "watches" } });
      });
      await page.goto("/org/new-lead");
      const next = page.getByTestId("assistant-wizard-next");
      await page.getByTestId("assistant-wizard-existing").click();
      await page.getByTestId("assistant-wizard-skill-folder-opt").click();
      await page.getByTestId("assistant-wizard-skill-folder").fill("C:/Skills/new-studio");
      await next.click();
      await expect(page.getByTestId("assistant-wizard-check-pending")).toBeVisible();
      await expect(next).toBeDisabled();
      release();
      await expect(page.getByText(/Derived from the skill/)).toBeVisible();
      await expect(next).toHaveText("Use skill as is");
      await expect(page.getByTestId("assistant-wizard-intent-task-create")).toHaveCount(0);
      expect(writes).toEqual([]);
      expect(await overflow(page)).toEqual([]);
      await page.getByTestId("assistant-wizard-step-check").screenshot({ path: info.outputPath("checked-default.png"), animations: "disabled" });
      await next.click();
      await page.getByTestId("assistant-wizard-output").fill("Release notes");
      await next.click();
      await page.getByTestId("assistant-wizard-name").fill("Editor");
      await next.click();
      await expect(page.getByRole("link", { name: "Explore skill improvements" })).toHaveAttribute("href", "/org/assistants/editor?skill=improve");
      expect(writes).toEqual(["create"]);
    });

    test("reviews a report check before enabling it on a single assistant", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const requests: string[] = [];
      const token = "imp-" + "f".repeat(32);
      await page.route("**/api/org/leads/planner/learnings/list", (route) => route.fulfill({ json: {
        lines: [{ line: 1, hash, valid: true, folded: false, text: "- 2026-12-16: Reports should end with a Next steps section. → synthetic" }],
        unfolded: 1, listHash: hash, remind: false,
      } }));
      await page.route("**/api/org/leads/planner/messages", (route) => route.fulfill({ json: { messages: [], total: 0 } }));
      await page.route("**/api/org/leads/planner/skill-overview", (route) => route.fulfill({ json: {
        skill: "studio", baseline: "present", capabilitiesExcerpt: false, intent: {
          purpose: "Prepare the studio’s weekly reports.", source: "written", confirmed: true, capabilities: [], scenarios: [], nonGoals: [],
        },
      } }));
      await page.route("**/api/org/leads/planner/skill/improve", (route) => {
        const request = route.request().postDataJSON();
        requests.push(request.action);
        const base = { skill: "studio", affected: ["planner"], active: [] };
        if (request.action === "assess") {
          expect(request).toEqual({ action: "assess", source: "learning", line: 1, hash, scope: "personal" });
          return route.fulfill({ json: { ...base, assessment: { state: "ready", message: "The proposed check passed both tests.", cached: true },
            suggestions: [{
              kind: "code", title: "Require a Next steps section", reason: "Give readers a clear place to find their next actions.",
              change: "Reports must include a Next steps heading before Leadwright accepts them.",
              verification: "The example with the heading passed. The example without it was refused.",
              source: "learning", line: 1, hash, scope: "personal", token,
              program: { code: "report => /^## Next steps$/m.test(report)", tests: [
                { input: "## Next steps", expected: true }, { input: "## Summary", expected: false },
              ] },
            }],
          } });
        }
        expect(request).toEqual({ action: "apply", source: "learning", line: 1, hash, scope: "personal", token });
        return route.fulfill({ json: { ...base, suggestions: [], active: [
          { title: "Require a Next steps section", scope: "personal", token, affected: ["planner"] },
        ] } });
      });

      await page.goto("/org/assistants/planner");
    await page.getByRole("radio", { name:/^Learning(?: \(\d+ new\))?$/ }).click();
      await page.locator("summary").filter({hasText:"Rules and sources"}).click();
      const line = page.getByTestId("assistant-learned-line-1");
      await line.locator("summary").filter({hasText:"Improve using this learning"}).click();
      await line.scrollIntoViewIfNeeded();
      const inspect = line.getByText("Inspect code and tests");
      const review = line.getByRole("button", { name: "Review output check" });
      const summary = line.getByText("Claude’s assessment · saved result.");
      await expect(summary).toBeVisible();
      await summary.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("assessment-summary.png"), animations: "disabled" });
      await expect(line.getByText("Expected: Refuse")).not.toBeVisible();
      await review.scrollIntoViewIfNeeded();
      await expect(review).toBeInViewport({ ratio: 1 });
      if (touch) expect((await review.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await review.click({ trial: true });
      await page.screenshot({ path: info.outputPath("generated-check.png"), animations: "disabled" });
      if (touch) await inspect.tap();
      else {
        await inspect.focus();
        await expect(inspect).toBeFocused();
        await page.keyboard.press("Enter");
      }
      const refusal = line.getByText("Expected: Refuse");
      await refusal.scrollIntoViewIfNeeded();
      await expect(refusal).toBeInViewport({ ratio: 1 });
      expect(await overflow(page)).toEqual([]);
      await page.screenshot({ path: info.outputPath("code-and-tests.png"), animations: "disabled" });
      await review.click();
      const dialog = page.getByTestId("skill-improvement-confirm");
      await expect(dialog).toContainText("Studio planner");
      await expect(dialog).toContainText("Reports must include a Next steps heading");
      expect(requests).toEqual(["assess"]);
      await page.screenshot({ path: info.outputPath("personal-code-confirmation.png"), animations: "disabled" });
      await dialog.getByRole("button", { name: "Cancel" }).click();
      expect(requests).toEqual(["assess"]);
      await review.click();
      await dialog.getByRole("button", { name: "Apply output check" }).click();
      await expect(line.getByText("Improvement applied.")).toBeVisible();
      expect(requests).toEqual(["assess", "apply"]);
      await expect(page.getByTestId("assistant-fold")).toBeEnabled();
    });

    test("shows only available changes and confirms shared apply and undo", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const writes: unknown[] = [];
      let active = false;
      let refused = false;
      await page.route("**/api/org/leads/planner/learnings/list", (route) => route.fulfill({ json: {
        lines: [{ line: 1, hash, valid: true, folded: false, text: "- 2026-12-16: Use a friendly tone in the opening. → synthetic" }],
        unfolded: 1, listHash: hash, remind: false,
      } }));
      await page.route("**/api/org/leads/planner/skill/improve", async (route) => {
        const request = route.request().postDataJSON();
        const shared = request.scope === "shared";
        const owners = shared ? ["planner", "writer"] : ["planner"];
        const status = () => ({ skill: "studio", affected: active ? ["planner", "writer"] : [], suggestions: [], active: active ? [
          { title: "Keep submitted text short", scope: "shared", token: "imp-" + "b".repeat(32), affected: ["planner", "writer"], drift: ["skill-edited"] },
        ] : [] });
        if (request.action === "apply") {
          writes.push(request);
          if (!refused) {
            refused = true;
            return route.fulfill({ status: 412, json: { error: "conflict" } });
          }
          active = true;
        } else if (request.action === "undo") {
          writes.push(request);
          active = false;
        }
        if (request.action === "assess") {
          expect(request).toEqual({ action: "assess", source: "learning", line: 1, hash, scope: "personal" });
          return route.fulfill({ json: { ...status(), affected: owners,
            assessment: { state: "unavailable", message: "No assessment was run in this fixture.", cached: false }, suggestions: [{
            kind: "guidance", title: "Personal working style", reason: "this learning describes a personal style preference. The learning already keeps it.",
            change: "No change. The learning stays as it is.", source: "learning", line: 1, hash, scope: "personal",
          }] } });
        }
        if (request.action !== "preview") return route.fulfill({ json: status() });
        return route.fulfill({ json: { ...status(), affected: owners, suggestions: active && shared ? [] : [{
          kind: "code", title: "Keep submitted text short", change: "Each submission must be a text file with at most 120 words. Drafts stay available. You can undo this check.",
          reason: "Leadwright can count the words in a submitted output.", source: "skill",
          line: 2, hash, scope: request.scope, token: shared ? "imp-" + "b".repeat(32) : "imp-" + "c".repeat(32),
        }] } });
      });

      await page.goto("/org/assistants/planner");
    await page.getByRole("radio", { name:/^Learning(?: \(\d+ new\))?$/ }).click();
      await page.locator("summary").filter({hasText:"Rules and sources"}).click();
      const line = page.getByTestId("assistant-learned-line-1");
      await line.locator("summary").filter({hasText:"Improve using this learning"}).click();
      await line.scrollIntoViewIfNeeded();
      await expect(line.getByText("Personal working style")).toBeVisible();
      await expect(line.getByRole("button", { name: /Apply/ })).toHaveCount(0);
      const dismiss = line.getByRole("button", { name: "Dismiss suggestion" });
      await dismiss.scrollIntoViewIfNeeded();
      await expect(dismiss).toBeInViewport({ ratio: 1 });
      await dismiss.click({ trial: true });
      const footerBox = await page.getByTestId("assistant-fold").boundingBox();
      const actionBox = await dismiss.boundingBox();
      expect(actionBox).not.toBeNull();
      expect(footerBox).not.toBeNull();
      expect(actionBox!.y + actionBox!.height).toBeLessThanOrEqual(footerBox!.y);
      if (touch) expect(actionBox!.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: info.outputPath("learning.png"), animations: "disabled" });
      if (touch) await dismiss.tap();
      else await dismiss.click();
      await expect(line.getByText("Personal working style")).toHaveCount(0);
      expect(writes).toEqual([]);

      await page.getByRole("radio", { name: "Settings", exact: true }).click();
      await page.getByRole("link", { name: "Skill details", exact: true }).click();
      const open = page.getByRole("button", { name: "Suggestions", exact: true });
      if (touch) {
        expect((await open.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await open.tap();
      } else {
        await open.focus();
        await expect(open).toBeFocused();
        await page.keyboard.press("Enter");
      }
      const panel = page.getByTestId("skill-improvements");
      await expect(panel.getByText("Each submission must be a text file with at most 120 words. Drafts stay available. You can undo this check.")).toBeVisible();
      await expect(panel.getByText("Affects Studio planner", { exact: true })).toBeVisible();
      expect(await overflow(page)).toEqual([]);
      await panel.screenshot({ path: info.outputPath("personal.png"), animations: "disabled" });

      await panel.getByRole("button", { name: "Preview shared option" }).click();
      const review = panel.getByRole("button", { name: "Review shared change" });
      await review.click();
      const confirm = page.getByTestId("skill-improvement-confirm");
      await expect(confirm).toContainText("Studio planner, Studio writer");
      if (touch) expect((await confirm.getByRole("button", { name: "Apply shared improvement" }).boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await confirm.screenshot({ path: info.outputPath("shared-confirmation.png"), animations: "disabled" });
      await confirm.getByRole("button", { name: "Cancel" }).click();
      expect(writes).toEqual([]);
      await review.click();
      await confirm.getByRole("button", { name: "Apply shared improvement" }).click();
      await expect(panel.getByRole("alert")).toContainText("Read a fresh preview");
      await expect(review).toBeDisabled();
      await panel.screenshot({ path: info.outputPath("stale.png"), animations: "disabled" });
      await panel.getByRole("button", { name: "Check current improvements" }).click();
      await expect(review).toBeEnabled();
      await review.click();
      await confirm.getByRole("button", { name: "Apply shared improvement" }).click();
      await expect(panel.getByText("Improvement applied.")).toBeVisible();
      await expect(panel.getByRole("region", { name: "Active improvements" })).toContainText("Studio planner, Studio writer");
      await expect(panel.getByText("The skill text changed.")).toBeVisible();
      await panel.getByRole("button", { name: "Undo", exact: true }).click();
      await expect(confirm).toContainText("Studio planner, Studio writer");
      await confirm.getByRole("button", { name: "Undo improvement" }).click();
      await expect(panel.getByText("Improvement undone.")).toBeVisible();
      expect(writes).toEqual([
        { action: "apply", source: "skill", line: 2, hash, scope: "shared", token: "imp-" + "b".repeat(32) },
        { action: "apply", source: "skill", line: 2, hash, scope: "shared", token: "imp-" + "b".repeat(32) },
        { action: "undo", scope: "shared", token: "imp-" + "b".repeat(32) },
      ]);
      await page.getByRole("radio", { name:/^Learning(?: \(\d+ new\))?$/ }).click();
      await expect(line.getByText("Use a friendly tone in the opening.", { exact: true })).toBeVisible();
    });
  });
}
