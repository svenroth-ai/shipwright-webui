import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { contrastRatio } from "../helpers/contrast";

const root = guardedLeadsRoot();
const sizes = [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const;


for (const [width, height, touch] of sizes) {
  test.describe("Skill creator at " + width, { tag: ["@FR-01.84", "@FR-01.73"] }, () => {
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


    test("resumes the interview, reviews a proposal, then checks the saved skill", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const plan = { name: "weekly-brief", intent: "Turn project updates into a weekly brief.",
        capabilities: ["Group agreed actions by project", "Highlight missing due dates"],
        scenarios: ["When no date was agreed, mark the action as undated."],
        instructions: "Use confirmed actions only.", boundaries: ["No publishing or sending messages."] };
      const question = "Who will read the brief?";
      const audit = "Use the agreed actions as the only source. No edits needed.";
      const calls: string[] = [];
      let revision = 0;
      await page.route("**/api/org/skill-creator", async route => {
        const q = route.request().postDataJSON();
        if (q.action !== "read") {
          expect(q.revision).toBe(revision);
          calls.push(q.action);
          ++revision;
        }
        const messages = [{ role: "user", text: "Write a weekly brief from project updates." }, { role: "assistant", text: question },
          { role: "user", text: "The project team." }, { role: "assistant", text: "Here’s a draft for your team." }];
        await route.fulfill({ json: { revision, messages: messages.slice(0, revision * 2),
          ...(revision >= 2 ? { plan, audit } : {}), ...(revision === 3 ? { folder: "C:/Skills/weekly-brief" } : {}),
          ready: revision === 2, costUsd: 0.17 } });
      });
      await page.route("**/api/org/assistants/skill-check?*", route => route.fulfill({ json: {
        skill: plan.name, durationMs: 5, underControl: false, changedSinceControl: false,
        intent: { purpose: plan.intent, source: "derived", confirmed: false, capabilities: [], scenarios: [], nonGoals: [] },
      } }));
      const shot = async (name: string) => {
        const panel = page.locator(".aw-creator");
        expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
        const colors = await panel.evaluate(el => Array.from(el.querySelectorAll("h1,h2,p,summary,button:not(:disabled)"))
          .filter(e => e.getClientRects().length).map(e => {
            let b = e;
            while (b.parentElement && getComputedStyle(b).backgroundColor === "rgba(0, 0, 0, 0)") b = b.parentElement;
            return [getComputedStyle(e).color, getComputedStyle(b).backgroundColor, e.textContent!] as const;
          }));
        for (const [f, b, t] of colors) expect(contrastRatio(f, b), t).toBeGreaterThanOrEqual(4.5);
        await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
      };
      await page.goto("/org/new-lead");
      const start = page.getByRole("button", { name: /Create a new skill/ });
      await expect(start).toBeVisible();
      await shot("choose");
      await start.click();
      await page.getByLabel("Your goal").fill("Write a weekly brief from project updates.");
      await page.getByLabel("Your goal").blur();
      const [border, background] = await page.getByLabel("Your goal").evaluate(el => {
        const style = getComputedStyle(el);
        return [style.borderTopColor, style.backgroundColor] as const;
      });
      expect(contrastRatio(border, background)).toBeGreaterThanOrEqual(3);
      const send = page.getByRole("button", { name: "Send to Claude" });
      await expect(page.getByText("This conversation is saved for your organisation.")).toBeVisible();
      await shot("intro");
      await send.click();
      await expect(page.getByLabel("Your reply")).toBeVisible();
      await page.reload();
      await start.click();
      await expect(page.locator(".ac-answer")).toContainText(question);
      await page.getByLabel("Your reply").fill("The project team.");
      await shot("reply");
      await send.click();
      const save = page.getByRole("button", { name: "Save and check skill" });
      await expect(save).toBeEnabled();
      await shot("preview");
      await page.getByText("Prompt review", { exact: true }).click();
      await expect(page.getByText(audit)).toBeVisible();
      await shot("audit");
      expect(calls).toEqual(["turn", "turn"]);
      await save.click();
      await expect(page.getByTestId("assistant-wizard-check-result")).toBeVisible();
      expect(calls).toEqual(["turn", "turn", "save"]);
    });
  });
}
