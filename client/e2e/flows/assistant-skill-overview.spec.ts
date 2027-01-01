import { chooseMenu } from "../helpers/chooseMenu";
import { expect, test, type Locator } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { contrastRatio } from "../helpers/contrast";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { overflow } from "../helpers/settings-measure";

const root = guardedLeadsRoot();
const sizes = [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const;
const observation = { lastAttemptAt: "2026-12-16T09:00:00Z", lastSuccessAt: "2026-12-16T09:00:00Z",
  pending: 0, excluded: 0, problem: null };

for (const [width, height, touch] of sizes) {
  test.describe("Skill overview at " + width, { tag: "@FR-01.71" }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });

    test.beforeEach(() => {
      removeLeadsPath(root);
      mkdirSync(path.join(root, "planner"), { recursive: true });
      writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), leadwrightStateJson({
        planner: { name: "Release planner", watcherFocus: "Learn how I review release notes.", stage: "watches", schedule: "0 8 * * 1-5" },
      }));
    });

    test.afterEach(() => removeLeadsPath(root));

    test("reviews one saved Codex session without changing other access", async ({ page }, info) => {
      async function visibleAction(action: Locator) {
        await action.evaluate((button) => button.scrollIntoView({ block: "center" }));
        await expect(action).toBeInViewport({ ratio: 1 });
        expect(await action.evaluate((button) => {
          const { left, right, top, bottom } = button.getBoundingClientRect();
          const x = (left + right) / 2;
          return left >= 0 && right <= innerWidth &&
            [top + 5, bottom - 5].every((y) => button.contains(document.elementFromPoint(x, y)));
        })).toBe(true);
      }
      const thread = "12345678-1234-4123-8123-123456789abc";
      const folder = "C:/Users/Sam/Documents/Working drafts";
      const requests: unknown[] = [];
      let revision = 7;
      let folders: string[] = [];
      let queued = false;
      const sources = { claude: { mode: "none" }, codex: { mode: "sessions", sessions: [{ threadId: thread, project: "C:/Projects/Release" }] } };
      await page.route("**/api/org/assistants/planner/communication", route =>
        route.fulfill({ json: { rev: revision, enabled: true, recipients: [], people: [] } }));
      await page.route("**/api/org/assistants/planner/observation-scope", route =>
        route.fulfill({ json: { rev: revision, sources, editable: true } }));
      await page.route("**/api/org/assistants/planner/codex-session/" + thread, route => {
        const request = route.request().postDataJSON();
        requests.push(request);
        if (request.action === "inspect") return route.fulfill({ json: { result: "inspected", revision,
          candidates: [folder], selected: folders, incomplete: false, replayActive: queued } });
        expect(request.revision).toBe(revision);
        revision++;
        if (request.action === "save-folders") folders = request.folders;
        else queued = true;
        return route.fulfill({ json: { result: queued ? "queued" : "saved", revision } });
      });
      await page.route("**/api/org/leads/planner/**", route => {
        const endpoint = new URL(route.request().url()).pathname;
        if (endpoint.endsWith("/observation-status")) return route.fulfill({ json: { claude: observation,
          codex: queued ? { ...observation, pending: 4, lastReviewAt: observation.lastAttemptAt } : observation, sessions: [
          { client: "codex", label: "Release · 56789abc", state: queued ? "working" : "ready", lastAttemptAt: observation.lastAttemptAt,
            coverage: { direct: 22, outsideScope: 4, automatic: 8, excluded: 0, unverified: 1 },
            ...(queued ? { replay: true, active: true, reviewed: 3 } : {}) },
        ] } });
        if (endpoint.endsWith("/skill-overview")) return route.fulfill({ json: { skill: "planner", baseline: "present", capabilitiesExcerpt: false,
          intent: { purpose: "Prepare clear release notes.", source: "written", confirmed: true, capabilities: [], scenarios: [], nonGoals: [] } } });
        if (endpoint.endsWith("/messages")) return route.fulfill({ json: { messages: [], total: 0 } });
        if (endpoint.endsWith("/learnings/list")) return route.fulfill({ json: { lines: [], unfolded: 0, listHash: "0123456789abcdef", remind: false } });
        return route.fallback();
      });
      await page.goto("/org/assistants/planner");
      await page.getByRole("radio", {name:"Settings",exact:true}).click();
      await page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}).click();
      const access = page.getByTestId("assistant-observation-access");
      const captureNarrow = async (action: Locator, name: string) => {
        if (width !== 390) return;
        await page.setViewportSize({ width: 320, height: 760 });
        await visibleAction(action);
        await page.screenshot({ path: info.outputPath("320-" + name + ".png"), animations: "disabled" });
        await page.setViewportSize({ width, height });
      };
      await access.getByRole("button", { name: "Recover a Codex session" }).click();
      await chooseMenu(access.getByLabel("Saved session"), thread);
      expect(requests).toEqual([]);
      await access.getByRole("button", { name: "Check this session" }).click();
      const option = access.getByRole("checkbox", { name: folder });
      await option.check();
      const confirmFolders = access.getByRole("button", { name: "Confirm folders" });
      await captureNarrow(confirmFolders, "codex-session-folders");
      await visibleAction(confirmFolders);
      await page.screenshot({ path: info.outputPath("codex-session-folders.png"), animations: "disabled" });
      await expect(access.getByRole("button", { name: "Review this session again" })).toBeDisabled();
      expect(requests).toEqual([{ action: "inspect" }]);
      await confirmFolders.click();
      await expect(access.getByText("Working folders saved for this session.")).toBeVisible();
      await expect(access.getByRole("checkbox", { name: folder })).toBeChecked();
      await access.getByRole("button", { name: "Review this session again" }).click();
      await access.getByRole("button", { name: "Cancel", exact: true }).click();
      expect(requests.filter((request) => (request as { action: string }).action === "replay")).toHaveLength(0);
      await access.getByRole("button", { name: "Review this session again" }).focus();
      await page.keyboard.press("Enter");
      const confirmReview = access.getByRole("button", { name: "Confirm re-review" });
      await captureNarrow(confirmReview, "codex-session-recovery");
      await visibleAction(confirmReview);
      expect(await overflow(page)).toEqual([]);
      await page.screenshot({ path: info.outputPath("codex-session-recovery.png"), animations: "disabled" });
      await access.getByRole("button", { name: "Confirm re-review" }).click();
      await expect(access.getByText("Re-review requested. See Observation sources for progress.")).toBeVisible();
      expect(requests.filter((request) => (request as { action: string }).action !== "inspect")).toEqual([
        { action: "save-folders", revision: 7, folders: [folder] }, { action: "replay", revision: 8 },
      ]);
      const coverage = page.getByTestId("assistant-observation-sources");
      await coverage.locator(":scope > summary").click();
      await coverage.getByRole("button", { name: "Show details" }).click();
      await expect(coverage.getByText("22 verified human inputs in the scan")).toBeVisible();
      await expect(coverage.getByText("Re-reviewed inputs: 3")).toBeVisible();
      await coverage.getByText("Re-reviewed inputs: 3").scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("codex-session-coverage.png"), animations: "disabled" });
      await page.route("**/api/org/assistants/planner/codex-session/" + thread, route =>
        route.fulfill({ status: 409, json: { error: "codex_session_refused" } }));
      await access.getByRole("button", { name: "Check this session" }).click();
      const removeFolders = access.getByRole("button", { name: "Remove added folders" });
      await captureNarrow(removeFolders, "codex-session-remove");
      await visibleAction(removeFolders);
      await removeFolders.click();
      const removeConfirmation = access.getByRole("button", { name: "Confirm removal" });
      await captureNarrow(removeConfirmation, "codex-session-remove-confirmation");
      await visibleAction(removeConfirmation);
      await access.getByRole("button", { name: "Cancel" }).click();
      expect(requests.filter((request) => (request as { action: string }).action === "save-folders")).toHaveLength(1);
    });


    test("reviews two confirmed learnings before activating managed guidance", { tag: "@FR-01.83" }, async ({ page }, info) => {
      const first = { decision: "learning.report-decision", hash: "a".repeat(16), text: "Lead with the decision." };
      const second = { decision: "learning.report-exception", hash: "b".repeat(16), text: "If no decision was made, say what is still open." };
      const token = "f".repeat(64);
      const draft = { token, audit: "The instruction stays within the reporting skill.", outstanding: [], rules: [{
        instruction: "Lead with the decision. If none was made, start with the open question.",
        decisions: [first.decision, second.decision], examples: [
          { decision: first.decision, situation: "The release date is confirmed.", expected: "Open with the confirmed date." },
          { decision: second.decision, situation: "The release date is still open.", expected: "Open with the question about the date." },
        ],
      }] };
      const actions: string[] = [];
      await page.route("**/api/org/leads/planner/skill/evolve", async (route) => {
        const body = route.request().postDataJSON();
        actions.push(body.action);
        const common = { scope: "personal", available: [], active: [] };
        const consolidation = body.action === "consolidation-status" ? { ...common, available: [first, second] }
          : body.action === "consolidation-prepare" ? { ...common, draft: body.delivery === "version" ? { ...draft,
            comparison: { name: "lw-version-" + "f".repeat(24), before: "Write release notes.", after: "Write release notes. Lead with the decision." },
          } : draft }
          : { ...common, active: [{ token, valid: body.action === "consolidation-retire", rules: body.action === "consolidation-retire" ? 0 : 1,
            unavailable: body.action === "consolidation-retire" ? [] : [{ index: 0, decisions: [first.decision, second.decision] }] }] };
        return route.fulfill({ json: { skill: "planner", affected: ["planner"], consolidation } });
      });
      await page.goto("/org/assistants/planner");
      await page.getByRole("radio", { name: "Settings", exact: true }).click();
      await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
      const open = page.getByRole("button", { name: "Improve from confirmed learnings" });
      await open.focus();
      await page.keyboard.press("Enter");
      const modal = page.getByTestId("skill-consolidation");
      await expect(modal).toBeVisible();
      expect(actions).toEqual([]);
      await modal.getByRole("button", { name: "Find confirmed learnings" }).click();
      await modal.getByRole("checkbox", { name: first.text }).check();
      await modal.getByRole("checkbox", { name: second.text }).check();
      await modal.getByRole("button", { name: "Prepare suggestion" }).click();
      const approve = modal.getByRole("button", { name: "Use this guidance" });
      await expect(approve).toBeDisabled();
      await expect(modal.getByText(second.text)).toHaveCount(0);
      await expect(modal.getByText("The release date is still open.")).toBeVisible();
      await approve.scrollIntoViewIfNeeded();
      await expect(approve).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("reviewed-guidance-" + width + ".png"), animations: "disabled" });
      await modal.getByRole("checkbox", { name: /I reviewed each example/ }).check();
      await approve.click();
      await expect(modal.getByText("Reviewed changes recorded: 1")).toBeVisible();
      await modal.getByRole("button", { name: "Remove unavailable guidance" }).click();
      const remove = modal.getByRole("button", { name: "Confirm removal" });
      await expect(remove).toBeVisible();
      await remove.scrollIntoViewIfNeeded();
      await expect(remove).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("withdrawn-guidance-" + width + ".png"), animations: "disabled" });
      await remove.click();
      await expect(modal.getByText("Reviewed changes recorded: 0")).toBeVisible();
      expect(actions).toEqual(["consolidation-status", "consolidation-prepare", "consolidation-activate", "consolidation-retire"]);
      await modal.getByRole("button", { name: "Check again" }).click();
      await modal.getByRole("checkbox", { name: first.text }).check();
      await chooseMenu(modal.getByLabel("How should this be used?"), "version");
      await modal.getByRole("button", { name: "Prepare suggestion" }).click();
      await modal.getByText("Compare skill instructions").click();
      await expect(modal.getByText("Write release notes. Lead with the decision.")).toBeVisible();
      const saveVersion = modal.getByRole("button", { name: "Save and assign version" });
      await expect(saveVersion).toBeDisabled();
      await saveVersion.scrollIntoViewIfNeeded();
      await expect(saveVersion).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("reusable-version-" + width + ".png"), animations: "disabled" });
      expect(actions.filter((action) => action === "consolidation-activate")).toHaveLength(1);
    });

    test("compares a learning focus draft without automatic writes", async ({ page }, info) => {
      const saves: unknown[] = [];
      let calls = 0;
      await page.route("**/api/org/leads/planner/**", async route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/refine-focus")) {
          calls++;
          return route.fulfill({ json: calls === 1
            ? { question: "Which edits matter most?", draft: "", costUsd: 0.01 }
            : { question: "", draft: "Notice how I replace technical details with customer benefits.", costUsd: 0.02 } });
        }
        if (path.endsWith("/settings/focus")) {
          saves.push(route.request().postDataJSON());
          return route.fulfill({ json: { rev: 2, changed: true, id: "planner" } });
        }
        if (path.endsWith("/messages")) return route.fulfill({ json: { messages: [], total: 0 } });
        if (path.endsWith("/learnings/list")) return route.fulfill({ json: { lines: [], unfolded: 0, listHash: "0123456789abcdef", remind: false } });
        if (path.endsWith("/observation-status")) return route.fulfill({ json: { claude: observation, codex: observation } });
        if (path.endsWith("/skill-overview")) return route.fulfill({ json: {
          skill: "planner", baseline: "present", capabilitiesExcerpt: false,
          intent: { purpose: "Prepare clear release notes.", source: "written", confirmed: true,
            capabilities: [], scenarios: [], nonGoals: [] },
        } });
        return route.fallback();
      });
      await page.goto("/org/assistants/planner");
      await page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}).click();
      await expect(page.getByText("Learn how I review release notes.")).toBeVisible();
      await page.getByTestId("edit-focus").click();
      await expect(page.getByRole("button", { name: "Help me refine" })).toBeVisible();
      expect(calls).toBe(0);
      await page.screenshot({ path: info.outputPath("manual.png"), animations: "disabled" });
      await page.getByRole("button", { name: "Use guided questions" }).click();
      await expect(page.getByText(/Estimated cap of/)).toBeVisible();
      await page.getByRole("button", { name: "Ask Claude" }).click();
      await page.getByLabel("Which edits matter most?").fill("Customer benefits");
      await page.getByRole("button", { name: "Send answer" }).click();
      const draft = page.getByLabel("Suggested focus (editable)");
      await expect(draft).toHaveValue(/customer benefits/);
      expect(await overflow(page)).toEqual([]);
      await page.screenshot({ path: info.outputPath("focus.png"), animations: "disabled" });
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      expect(saves).toEqual([]);
      await page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}).click();
      await page.getByTestId("edit-focus").click();
      await expect(page.getByLabel("New focus")).toHaveValue("Learn how I review release notes.");
      await page.route("**/api/org/leads/planner/refine-focus", route => route.fulfill({ status: 503, json: { error: "refinement_unavailable" } }), { times: 1 });
      await page.getByRole("button", { name: "Use guided questions" }).click();
      await expect(page.getByText(/Estimated cap of/)).toBeVisible();
      await page.getByRole("button", { name: "Ask Claude" }).click();
      await expect(page.getByText(/Claude could not help/)).toBeVisible();
      await page.getByLabel("New focus").fill("Review customer benefits.");
      await page.getByTestId("assistant-edit-save").click();
      await expect.poll(() => saves).toEqual([{ rev: 1, change: { watcherFocus: "Review customer benefits." } }]);
      expect(calls).toBe(2);
      await page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}).click();
      await page.getByTestId("edit-focus").click();
      calls = 0;
      await page.getByRole("button", { name: "Use guided questions" }).click();
      await expect(page.getByText(/Estimated cap of/)).toBeVisible();
      await page.getByRole("button", { name: "Ask Claude" }).click();
      await page.getByLabel("Which edits matter most?").fill("Customer benefits");
      await page.getByRole("button", { name: "Send answer" }).click();
      await draft.fill("Notice concrete customer outcomes.");
      expect(saves).toHaveLength(1);
      await page.getByRole("button", { name: "Accept and save" }).click();
      await expect.poll(() => saves[1]).toEqual({ rev: 1, change: { watcherFocus: "Notice concrete customer outcomes." } });
    });

    test("shows useful intent on arrival and checks the baseline only after explicit activation", { tag: ["@FR-01.71"] }, async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      let fullChecks = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      await page.route("**/api/org/leads/planner/**", async (route) => {
        const { pathname, searchParams } = new URL(route.request().url());
        if (pathname.endsWith("/skill-overview")) return route.fulfill({ json: {
          skill: "planner", baseline: "present", capabilitiesExcerpt: true,
          intent: { purpose: "Prepare clear release notes for the studio.",
            source: width === 390 ? "derived" : "written", confirmed: width !== 390,
            capabilities: [{ id: "CAP-1", text: "Group changes by what users can do." },
              { id: "CAP-2", text: "Highlight changes that need action." }],
            scenarios: [{ id: "SCN-1", text: "Draft notes when a release is ready." },
              { id: "SCN-2", text: "Link the corresponding item, such as studio-release-notes-draft-workflow-regression-and-accessibility-review-artifact." }],
            nonGoals: [{ id: "NG-1", text: "Never publish or deploy a release." }] },
        } });
        if (pathname.endsWith("/control-status")) {
          fullChecks++;
          expect(searchParams.get("skill")).toBe("planner");
          await gate;
          return route.fulfill({ json: { underControl: true, changedSinceControl: false } });
        }
        if (pathname.endsWith("/messages")) return route.fulfill({ json: { messages: [], total: 0 } });
        if (pathname.endsWith("/learnings/list")) return route.fulfill({ json: { lines: [], unfolded: 0, listHash: "0123456789abcdef", remind: false } });
        if (pathname.endsWith("/observation-status")) return route.fulfill({ json: { claude: observation, codex: observation } });
        return route.fallback();
      });
      await page.goto("/org/assistants/planner");
      await page.getByRole("radio",{name:"Settings",exact:true}).click();
      await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
      const panel = page.getByTestId("assistant-skill-overview");
      await expect(panel.getByText("Prepare clear release notes for the studio.")).toBeVisible();
      await expect(panel.getByText("Selected capabilities")).toBeVisible();
      await expect(panel.getByText("Group changes by what users can do.")).toBeVisible();
      await expect(panel.getByText(width === 390 ? /Derived from the skill/ : "Confirmed intent")).toBeVisible();
      await expect(panel.getByText("An approved baseline is on file.")).toBeVisible();
      await page.goto("/org/assistants/planner?tab=settings&setting=role");
      await page.locator("summary").filter({hasText:"Autonomy"}).click();
      const stage = page.getByTestId("assistant-stage");
      const selected = stage.getByRole("radio", { name: "watches" });
      const inactive = stage.getByRole("radio", { name: "proposes" });
      await expect(selected).toHaveAttribute("aria-checked", "true");
      await expect(inactive).toHaveAttribute("aria-checked", "false");
      for (const radio of [selected, inactive]) {
        const [foreground, fill, border, track] = await radio.evaluate((element) => {
          const style = getComputedStyle(element);
          const track = getComputedStyle(element.closest('[role="radiogroup"]')!);
          return [style.color, style.backgroundColor, track.getPropertyValue("--field-line").trim(), track.backgroundColor];
        });
        expect(contrastRatio(foreground, fill === "rgba(0, 0, 0, 0)" ? track : fill)).toBeGreaterThanOrEqual(4.5);
        if (fill !== "rgba(0, 0, 0, 0)") {
          const channels = border.slice(1).match(/.{2}/g)!.map((hex) => parseInt(hex, 16));
          expect(contrastRatio(`rgb(${channels.join(", ")})`, track)).toBeGreaterThanOrEqual(3);
        }
      }
      await page.getByRole("radio", {name:"Overview",exact:true}).click();
      for (const id of ["assistant-current-tasks", "assistant-learning-summary", "assistant-job-summary"]) {
        const section = page.getByTestId(id);
        await expect(section).toBeVisible();
        await expect(section.locator(".studio-well, .org-card").first()).toHaveCSS("background-color", "rgb(255, 255, 255)");
      }
      await expect(page.getByTestId("assistant-messages-error")).toHaveCount(0);
      await page.getByRole("radio", {name:/^Learning(?: \(\d+ new\))?$/}).click();
      await page.locator(".assistant-confirmed-detail > summary").click();
      await expect(page.getByTestId("assistant-learned-empty")).toBeVisible();
      await page.getByTestId("assistant-observation-sources").locator(":scope > summary").click();
      await expect(page.getByTestId("assistant-observation-sources").getByText("Scan completed")).toHaveCount(2);
      await page.getByRole("radio", { name: "Settings", exact: true }).click();
      await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
      await expect(panel.getByText("Never publish or deploy a release.")).not.toBeVisible();
      const purpose = panel.getByText("Prepare clear release notes for the studio.");
      const job = page.getByTestId("assistant-job");
      await expect(job).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(job.locator(".assistant-job-content")).toHaveCSS("background-color", "rgb(255, 255, 255)");
      // The job text sits on the light content card, not on the translucent panel.
      const background = await job.locator(".assistant-job-content").evaluate((element) => getComputedStyle(element).backgroundColor);
      for (const text of [purpose, panel.getByText("An approved baseline is on file.")]) {
        const foreground = await text.evaluate((element) => getComputedStyle(element).color);
        expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
      // The heading sits on the light panel itself.
      const headingColor = await job.getByRole("heading", { name: "Skill details" }).evaluate((element) => getComputedStyle(element).color);
      expect(contrastRatio(headingColor, "rgb(255, 255, 255)")).toBeGreaterThanOrEqual(4.5);
      for (const button of [job.getByTestId("assistant-skill-edit"), job.getByTestId("assistant-skillmd-edit")]) {
        const [foreground, fill] = await button.evaluate((element) => {
          const style = getComputedStyle(element);
          return [style.color, style.backgroundColor];
        });
        expect(contrastRatio(foreground, fill)).toBeGreaterThanOrEqual(4.5);
      }
      const check = panel.getByRole("button", { name: "Check against baseline" });
      await expect(check).toHaveAccessibleDescription(/can run the skill’s tests/);
      const name = page.locator(".assistant-job-main");
      const explore = page.getByRole("button", { name: "Suggestions", exact: true });
      const [nameBox, purposeBox, checkBox, exploreBox] = await Promise.all([
        name.boundingBox(), purpose.boundingBox(), check.boundingBox(), explore.boundingBox(),
      ]);
      if (!nameBox || !purposeBox || !checkBox || !exploreBox) throw new Error("Skill overview controls are missing");
      expect(Math.abs(purposeBox.x - nameBox.x)).toBeLessThan(2);
      const changes = await page.getByRole("button", { name: "Skill changes", exact: true }).boundingBox();
      if (!changes) throw new Error("Missing skill changes action");
      expect(Math.abs(changes.x - nameBox.x)).toBeLessThan(2);
      expect(changes.y).toBe(exploreBox.y);
      expect(exploreBox.x).toBeGreaterThan(changes.x + changes.width);
      expect(exploreBox.height).toBe(changes.height);
      expect(checkBox.height).toBe(changes.height);
      const columns = await panel.evaluate(el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
      if (columns > 1) expect(checkBox.x).toBeGreaterThan(purposeBox.x + purposeBox.width);
      else {
        expect(Math.abs(checkBox.x - nameBox.x)).toBeLessThan(2);
        expect(checkBox.y).toBeGreaterThan(purposeBox.y + purposeBox.height);
      }
      expect(fullChecks).toBe(0);
      expect(await overflow(page)).toEqual([]);
      await page.screenshot({ path: info.outputPath("overview.png"), animations: "disabled" });
      await panel.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("overview-settings.png"), animations: "disabled" });

      const disclosure = panel.getByText("Examples and limits", { exact: true });
      if (touch) {
        expect((await disclosure.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await disclosure.tap();
      } else {
        await disclosure.focus();
        await expect(disclosure).toBeFocused();
        await page.keyboard.press("Enter");
      }
      const limit = panel.getByText("Never publish or deploy a release.");
      await expect(limit).toBeVisible();
      await limit.scrollIntoViewIfNeeded();
      await expect(limit).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("expanded-limits.png"), animations: "disabled" });
      expect(await overflow(page)).toEqual([]);
      expect(fullChecks).toBe(0);

      if (touch) expect((await check.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await check.click();
      await expect(panel.getByText(/Tests may be running/)).toBeVisible();
      release();
      await expect(panel.getByText("The skill met its approved baseline.")).toBeVisible();
      expect(fullChecks).toBe(1);
    });
  });
}
