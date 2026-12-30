import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { overflow } from "../helpers/settings-measure";

const root = guardedLeadsRoot();
const focus = "Learn how to improve the spacing, contrast and readability of complex forms on phones and tablets.";
const purpose = "Observe design reviews and learn how the team makes decisions.";
const lines = Array.from({ length: 25 }, (_, i) => ({
  line: i + 1, hash: (i + 1).toString(16).padStart(16, "0"), valid: true, folded: false,
  text: `- 2026-12-21 [source=operator scope=lead]: ${i % 2 ? "Keep error messages next to the field that needs attention." : "Group related controls and make the next action obvious."} → decision_log.md D${(i + 1).toString(16).toUpperCase().padStart(8, "0")}${"0".repeat(24)} (learning.case-${i})`,
}));

for (const [width, height, touch] of [[390,844,true], [820,1180,true], [1180,820,true], [1440,900,false]] as const) {
  test.describe(`Watcher overview at ${width}`, { tag: "@FR-01.71" }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });
    test.beforeEach(() => {
      removeLeadsPath(root);
      mkdirSync(path.join(root, "planner"), { recursive: true });
      const state = JSON.parse(leadwrightStateJson({ planner: { name: "UX/UI Designer", watcherFocus: focus, stage: "watches" } }));
      state.assistants.planner.skill = "leadwright-observer";
      writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), JSON.stringify(state));
    });
    test.afterEach(() => removeLeadsPath(root));
    test("keeps the brief and learning action together", async ({ page }, info) => {
      await page.route("**/api/org/leads/planner/**", route => {
        const endpoint = new URL(route.request().url()).pathname;
        if (endpoint.endsWith("/skill-overview")) return route.fulfill({ json: {
          skill: "leadwright-observer", baseline: "absent", capabilitiesExcerpt: false,
          intent: { purpose, source: "written", confirmed: true,
            capabilities: [{ id: "CAP-1", text: "Observe selected sessions." }, { id: "CAP-2", text: "Identify recurring design decisions." }],
            scenarios: [], nonGoals: [] },
        } });
        if (endpoint.endsWith("/messages")) return route.fulfill({ json: { messages: [], total: 0 } });
        if (endpoint.endsWith("/learnings/list")) return route.fulfill({ json: { lines, unfolded: lines.length, listHash: "0123456789abcdef", remind: false } });
        if (endpoint.endsWith("/learnings/reconcile")) return route.fulfill({ json: { promoted: 0, pending: 0, tooLong: 0 } });
        return route.fallback();
      });
      await page.route("**/api/org/skill-creator", route => route.request().postDataJSON().action === "listDrafts"
        ? route.fulfill({ json: { drafts: [], sourceDrafts: true } }) : route.fallback());
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/org/assistants/planner");
      const job = page.getByTestId("assistant-job-summary");
      await expect(job.getByText(purpose)).toBeVisible();
      await page.getByRole("radio", { name:/^Learning(?: \(\d+ new\))?$/ }).click();
      await expect(page.getByText(focus)).toBeVisible();
      await page.locator(".assistant-confirmed-detail > summary").click();
      const create = page.getByRole("link", { name: "Create a skill from learnings" });
      await expect(create).toBeEnabled();
      await expect(page.getByTestId("assistant-settings")).not.toBeVisible();
      await page.screenshot({ path: info.outputPath("watcher.png") });
      await create.scrollIntoViewIfNeeded();
      await expect(create).toBeInViewport({ ratio: 1 });
      const summary = page.getByTestId("assistant-learned-line-1").locator("summary");
      await summary.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(summary).toBeFocused();
      await expect(summary).toHaveCSS("outline-style", "solid");
      await page.keyboard.press("Enter");
      await expect(summary.locator("..")).toHaveAttribute("open", "");
      await page.screenshot({ path: info.outputPath("source.png") });
      await page.keyboard.press("Enter");
      await page.getByRole("radio",{name:"Settings",exact:true}).click();
      await expect(page.getByTestId("assistant-settings")).toBeVisible();
      await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
      await expect(page.getByTestId("assistant-skill-edit")).toBeVisible();
      const sizes = await page.getByTestId("assistant-job").locator(":is(button, summary):visible").evaluateAll(elements =>
        elements.map(el => {
          const style = getComputedStyle(el);
          const box = el.getBoundingClientRect();
          // On tablets the shared segmented control extends its hit area with ::after.
          const halo = el.classList.contains("sw-seg-item") ? parseFloat(getComputedStyle(el, "::after").height) || 0 : 0;
          return {
            label: el.textContent, width: box.width, height: Math.max(box.height, halo),
            font: parseFloat(style.fontSize), weight: style.fontWeight, radius: style.borderRadius,
            padding: style.paddingInline, rowButton: el.matches(".ax-btn2, .btn-outline"),
          };
        }));
      expect(sizes.filter(s => s.font < 12 || touch && (s.height < 44 || s.width < 44))).toEqual([]);
      const secondary = sizes.filter(s => s.rowButton);
      expect(secondary.length).toBeGreaterThan(0);
      expect(new Set(secondary.map(s => [s.font, s.weight, s.radius, s.padding].join("/"))).size).toBe(1);
      await page.getByRole("radio", {name:"Settings",exact:true}).click();
      await page.getByTestId("assistant-settings").evaluate(el => el.scrollIntoView({ block: "start" }));
      await page.screenshot({ path: info.outputPath("settings.png") });
      await page.locator(".assistant-page .org-ground").evaluate(el => { el.scrollTop = el.scrollHeight; });
      await page.screenshot({ path: info.outputPath("bottom.png") });
      expect(await overflow(page)).toEqual([]);
    });
  });
}
