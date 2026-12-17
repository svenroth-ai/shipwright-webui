/*
 * Settings rows after the design-check review (FR-01.38): Configure actions and Project settings share one action row,
 * Stack profiles is the prototype's boxed list with one vertical form, and the New task phase select has the same
 * frame as its sibling fields. Measured at 390 and 820 touch, 1180 touch and 1440 mouse.
 */
import { test, expect, type Locator } from "@playwright/test";
import { cleanupProject, seedProject, setActiveProject } from "../helpers/fixtures";
import { provideBundledProfiles } from "../helpers/desktop-control-proof";

const SIZES = [
  { w: 390, h: 844, touch: true },
  { w: 820, h: 1180, touch: true },
  { w: 1180, h: 820, touch: true },
  { w: 1440, h: 900, touch: false },
] as const;

const box = async (l: Locator) => (await l.boundingBox())!;
const style = (l: Locator, p: string) => l.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), p);

for (const { w, h, touch } of SIZES) {
  test.describe(`Settings rows at ${w}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch && w < 600 });

    test(`Configure actions: nothing overlaps, equal buttons, icon, chip colours (${w})`, async ({ page, request }) => {
      const names = ["Harbor API", "Atlas Web, the quarterly archive inventory and year-end records reconciliation project", "Beacon Mobile"];
      const projects: Awaited<ReturnType<typeof seedProject>>[] = [];
      for (const name of names) projects.push(await seedProject(request, { name }));
      try {
        await page.route(/\/api\/external\/projects\/([^/]+)\/actions$/, async (route) => {
          const res = await route.fetch();
          const json = await res.json();
          const id = /projects\/([^/]+)\/actions/.exec(route.request().url())![1];
          if (id === projects[1]!.projectId) json.fromUser = true;
          if (id === projects[2]!.projectId) json.diagnostics = [{ code: "actions_file_malformed", message: "Invalid JSON" }];
          await route.fulfill({ response: res, json });
        });
        await page.goto("/settings/actions");
        const rows = page.locator(projects.map((p) => `[data-testid="actions-config-row-${p.projectId}"]`).join(", "));
        await expect(rows).toHaveCount(3);
        const seen: Record<string, string> = {};
        for (let i = 0; i < 3; i++) {
          const row = rows.nth(i);
          const chip = row.locator(".actions-state");
          const upload = row.locator("label.actions-btn");
          const reset = row.locator("button.actions-btn");
          const [r, c, u, b] = [await box(row), await box(chip), await box(upload), await box(reset)];
          // the chip, the path and both buttons stay inside the row and never overlap one another
          for (const part of [c, u, b]) {
            expect(part.x).toBeGreaterThanOrEqual(r.x);
            expect(part.x + part.width).toBeLessThanOrEqual(r.x + r.width + 0.5);
          }
          const overlap = (a: typeof c, d: typeof c) => a.x < d.x + d.width && d.x < a.x + a.width && a.y < d.y + d.height && d.y < a.y + a.height;
          expect(overlap(c, u) || overlap(c, b) || overlap(u, b)).toBe(false);
          expect(c.width).toBeGreaterThan(50);
          // the chip is one line
          expect(c.height).toBeLessThan(30);
          // the same font size, weight and height; the icon shows
          for (const prop of ["font-size", "font-weight"]) expect(await style(upload, prop)).toBe(await style(reset, prop));
          expect(Math.round(u.height)).toBe(Math.round(b.height));
          await expect(upload.locator("svg")).toBeVisible();
          // a visible hairline border
          expect(await style(row, "border-top-width")).toBe("1px");
          expect(await style(row, "border-top-color")).not.toBe("rgba(0, 0, 0, 0)");
          seen[await chip.innerText()] = await style(chip, "color");
        }
        expect(seen["Custom"]).toBe("rgb(11, 79, 138)");
        expect(seen["Malformed"]).toBe("rgb(155, 28, 28)");
        expect(seen["Bundled"]).toBe("rgb(68, 64, 60)");
      } finally {
        for (const p of projects) await cleanupProject(request, p);
      }
    });

    test(`Project settings: the chip stays clear of the buttons and the buttons match (${w})`, async ({ page, request }) => {
      const project = await seedProject(request, { name: "Row demo" });
      try {
        await page.goto("/projects");
        await page.getByRole("button", { name: "Project settings", exact: true }).first().click();
        const area = page.getByTestId("project-settings-actions");
        await area.scrollIntoViewIfNeeded();
        const chip = area.locator(".actions-state");
        const upload = area.locator("label.actions-btn");
        const reset = area.locator("button.actions-btn");
        const [c, u, b] = [await box(chip), await box(upload), await box(reset)];
        const overlap = (a: typeof c, d: typeof c) => a.x < d.x + d.width && d.x < a.x + a.width && a.y < d.y + d.height && d.y < a.y + a.height;
        expect(overlap(c, u) || overlap(c, b)).toBe(false);
        if (w <= 430) expect(c.y + c.height).toBeLessThanOrEqual(u.y + 0.5); // narrow: the chip sits above the buttons
        for (const prop of ["font-size", "font-weight"]) expect(await style(upload, prop)).toBe(await style(reset, prop));
        expect(Math.round(u.height)).toBe(Math.round(b.height));
        await expect(upload.locator("svg")).toBeVisible();
      } finally {
        await cleanupProject(request, project);
      }
    });

    test(`Stack profiles: boxed profiles with Check at the right, one vertical form of equal fields (${w})`, async ({ page }) => {
      await provideBundledProfiles(page);
      await page.goto("/settings/stack-profiles");
      const profile = page.getByTestId("stack-profile-python");
      await expect(profile).toBeVisible();
      expect(await style(profile, "border-top-width")).toBe("1px");
      const [p, check] = [await box(profile), await box(page.getByTestId("stack-profile-check-python"))];
      expect(check.x + check.width).toBeGreaterThan(p.x + p.width - 24); // Check sits at the right end of its box
      const [from, name, scope, create] = [await box(page.getByTestId("stack-profiles-from")), await box(page.getByTestId("stack-profiles-name")), await box(page.getByTestId("stack-profiles-scope")), await box(page.getByTestId("stack-profiles-create-btn"))];
      expect(Math.round(from.width)).toBe(Math.round(name.width));
      expect(Math.round(scope.width)).toBe(Math.round(name.width));
      expect(from.y).toBeLessThan(name.y);
      expect(name.y).toBeLessThan(scope.y);
      expect(scope.y).toBeLessThan(create.y);
      expect(from.width).toBeGreaterThan(150);
    });

    test(`Stack profiles: Start from never collapses without options (${w})`, async ({ page }) => {
      await page.route(/\/api\/stack-profiles(?:\?.*)?$/, (route) => route.fulfill({ json: { status: "ok", report: { contract_version: 1, profiles: [], warnings: [], searched: [] } } }));
      await page.goto("/settings/stack-profiles");
      const from = page.getByTestId("stack-profiles-from");
      await expect(from).toBeVisible();
      expect((await box(from)).width).toBeGreaterThan(150);
    });

    test(`New task: the Phase select has the same frame as the other fields (${w})`, async ({ page, request }) => {
      const project = await seedProject(request, { name: "Phase demo", adopted: true });
      try {
        await setActiveProject(page, project.projectId);
        await page.goto("/");
        await page.getByTestId("create-menu-caret").click();
        await page.getByTestId("create-menu-item-new-task").click();
        const phase = page.getByTestId("new-issue-phase-select");
        await expect(phase).toBeVisible();
        const title = page.getByTestId("new-issue-description-input"); // the title field holds the focus ring on open
        expect(await style(phase, "border-top-color")).toBe(await style(title, "border-top-color"));
        expect(await style(phase, "border-top-width")).toBe(await style(title, "border-top-width"));
      } finally {
        await cleanupProject(request, project);
      }
    });
  });
}

test.describe("A narrow window with a mouse", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: false });
  test("the switch sits at the right end of its row, like on a touch phone", async ({ page }) => {
    await page.goto("/settings/reminder-mail");
    const row = page.locator("label.sw-switch-row").first();
    const sw = page.getByTestId("reminder-mail-enabled");
    await expect(sw).toBeVisible();
    const [r, s] = [await box(row), await box(sw)];
    expect(s.x).toBeGreaterThan(r.x + r.width / 2); // the switch is in the right half, the label text at the left
  });
});
