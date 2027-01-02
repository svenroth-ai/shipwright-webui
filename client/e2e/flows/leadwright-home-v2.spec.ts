import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";
import { leadwrightStateJson } from "../helpers/leadwright-state";

// Run this dedicated layout test through the isolated stack with
// SHIPWRIGHT_E2E_HOME_V2=1. The runner owns and deletes the temporary home.
test.skip(process.env.SHIPWRIGHT_E2E_HOME_V2 !== "1", "Requires the isolated layout-2 stack");
const root = path.join(homedir(), ".leadwright");

function file(relative: string, text: string) {
  assertHomeIsUnderTemp();
  if (process.env.SHIPWRIGHT_LEADS_ROOT !== root || process.env.LEADWRIGHT_LEADS_ROOT !== root) throw new Error("Unexpected fixture leads root");
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
}

for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]]) {
  test(`reads the migrated organization and its profile at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height });
    file("home.version", "2\n");
    file("leadwright.json", leadwrightStateJson({ designer: { name: "Synthetic UX Designer" } }));
    file("assistants/designer/learnings.md", "- 2026-12-01: Keep controls readable at narrow widths.\n");
    file("assistants/designer/.runtime/audit.jsonl", "");
    file("decisions/history.md", "# Decisions\n");
    file("decisions/proposed.md", "# Proposed decisions\n");
    file("sharedprofile.md", "# Shared profile\n");
    file("conventions.md", "# Working practices\n");
    const leads = await request.get("/api/org/leads");
    expect(leads.ok()).toBe(true);
    await page.goto("/org");
    const assistant = page.getByTestId("org-chart").getByRole("link", { name: /^Synthetic UX Designer/ });
    await expect(assistant).toBeVisible();
    await assistant.click();
    await expect(page.getByRole("heading", { name: "Synthetic UX Designer" })).toBeVisible();
    const learning = await request.get("/api/org/leads/designer/learnings");
    expect(learning.ok()).toBe(true);
    expect(await learning.text()).toContain("Keep controls readable at narrow widths.");
    if (process.env.SW_SHOT_DIR) await page.screenshot({ path: path.join(process.env.SW_SHOT_DIR, `home-${width}.png`), fullPage: true, animations: "disabled" });
  });
}
