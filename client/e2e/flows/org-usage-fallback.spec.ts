import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const root = guardedLeadsRoot();
test.afterEach(() => removeLeadsPath(root));

for (const width of [390, 1440]) {
  test(`shows fallback pricing on the assistant card at ${width}px`, async ({ page }, info) => { // @covers FR-01.71
    mkdirSync(path.join(root, "planner"), { recursive: true });
    writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ planner: { name: "Release planner" } }));
    writeFileSync(path.join(root, "planner", "usage.json"), JSON.stringify({
      leadId: "planner", windowDays: 7, asOf: new Date().toISOString(), costUsd: 12.50, runCount: 4, unpricedCallsTotal: 3,
    }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/org");
    const note = page.getByTestId("lead-usage-note");
    await expect(note).toContainText("3 unpriced calls estimated at fallback rates");
    await note.scrollIntoViewIfNeeded();
    await expect(note).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath(`usage-${width}.png`), animations: "disabled" });
  });
}
