import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { overflow } from "../helpers/settings-measure";

const root = guardedLeadsRoot();
for (const [width, height, touch] of [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const) {
  test.describe("Bundled watcher learning at " + width, { tag: "@FR-01.71" }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });
    test.beforeEach(() => {
      removeLeadsPath(root);
      mkdirSync(path.join(root, "planner"), { recursive: true });
      const state = JSON.parse(leadwrightStateJson({ planner: { name: "Release watcher", watcherFocus: "Learn release practices.", stage: "watches" } }));
      state.assistants.planner.skill = "leadwright-observer";
      writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), JSON.stringify(state));
      writeFileSync(path.join(root, "decision_log.md"), "## D78C44D47000000000000000000000000 [2026-12-21T09:00:00Z] planner\n\n- Put the decision first.\n");
    });
    test.afterEach(() => removeLeadsPath(root));
    test("recovery preserves creation from D learning and offers no bundled skill mutation", async ({ page }, info) => {
      let recovered = false;
      const creatorCalls: string[] = [];
      const prohibited: string[] = [];
      const line = { line: 1, hash: "a".repeat(16), valid: true, folded: false,
        text: "- 2026-12-21 [source=operator scope=lead]: Put the decision first. → decision_log.md D78C44D47000000000000000000000000 (learning.release)" };
      await page.route("**/api/org/leads/planner/**", route => {
        const endpoint = new URL(route.request().url()).pathname;
        if (endpoint.endsWith("/skill-overview")) return route.fulfill({ json: { skill: "leadwright-observer", baseline: "absent", capabilitiesExcerpt: false,
          intent: { purpose: "Learn how the operator works.", source: "written", confirmed: true, capabilities: [], scenarios: [], nonGoals: [] } } });
        if (endpoint.endsWith("/messages")) return route.fulfill({ json: { messages: [], total: 0 } });
        if (endpoint.endsWith("/learnings/list")) return route.fulfill({ json: { lines: recovered ? [line] : [], unfolded: recovered ? 1 : 0, listHash: "0123456789abcdef", remind: false } });
        if (endpoint.endsWith("/learnings/reconcile")) { recovered = true; return route.fulfill({ json: { promoted: 1, pending: 0, tooLong: 0 } }); }
        if (endpoint.endsWith("/skill/improve") || endpoint.endsWith("/skill/evolve")) {
          prohibited.push(endpoint); return route.fulfill({ status: 403, json: { error: "denied" } });
        }
        return route.fallback();
      });
      await page.route("**/api/org/assistants/planner/communication", route =>
        route.fulfill({ json: { rev: 1, enabled: true, recipients: [], people: [] } }));
      await page.route("**/api/org/skill-creator", route => {
        const request = route.request().postDataJSON();
        creatorCalls.push(request.action);
        if (request.action === "inspect") {
          expect(request.source).toEqual({ assistantId: "planner", learnings: [{ line: 1, hash: line.hash }] });
          return route.fulfill({ json: { problems: [] } });
        }
        if (request.action === "read") return route.fulfill({ json: { revision: 0, messages: [], ready: false, costUsd: null } });
        return route.fulfill({ status: 403, json: { error: "synthetic_only" } });
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/org/assistants/planner");
      const sheet = page.getByTestId("assistant-learned");
      await expect(sheet.getByRole("button", { name: "Retry recovery" })).toHaveCount(0);
      await expect(sheet.getByText("Put the decision first.", { exact: true })).toBeVisible();
      await expect(sheet.getByText(/Confirmed by you/)).toBeVisible();
      await expect(sheet.getByRole("button", { name: "Create a skill from learnings" })).toBeVisible();
      expect(await page.getByRole("button", { name: "Suggestions" }).count()).toBe(0);
      expect(await page.getByText("Advanced model task", { exact: true }).count()).toBe(0);
      expect(await page.getByRole("button", { name: "Check against baseline" }).count()).toBe(0);
      await sheet.scrollIntoViewIfNeeded();
      expect(prohibited).toEqual([]);
      expect(await overflow(page)).toEqual([]);
      await page.screenshot({ path: info.outputPath("watcher-confirmed.png"), animations: "disabled" });
      await sheet.getByRole("button", { name: "Create a skill from learnings" }).click();
      const creator = page.getByTestId("learning-skill");
      await expect(creator.getByText("D78C44D47")).toBeVisible();
      await expect(creator.getByRole("combobox")).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("watcher-creator-sources.png"), animations: "disabled" });
      await creator.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByLabel("Message Claude")).toBeVisible();
      await expect(page.getByText(/I’ll use your 1 selected learning and learning focus/)).toBeVisible();
      await expect(creator).toHaveCount(0);
      expect(creatorCalls).toEqual(["inspect", "read"]);
      await page.screenshot({ path: info.outputPath("watcher-creator-chat.png"), animations: "disabled" });
    });
  });
}
