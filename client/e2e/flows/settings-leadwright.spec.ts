import { expect, test } from "@playwright/test";
import { contrastRatio } from "../helpers/contrast";
import { endsAboveTabBar, overflow } from "../helpers/settings-measure";

const viewports = [
  { width: 390, height: 844, touch: true },
  { width: 820, height: 1180, touch: true },
  { width: 1180, height: 820, touch: true },
  { width: 1440, height: 900, touch: false },
];

for (const { width, height, touch } of viewports) {
  test.describe(`${width} × ${height}`, { tag: ["@FR-01.38", "@FR-01.73"] }, () => {
    test.use({ hasTouch: touch, isMobile: width === 390, viewport: { width, height } });

    test("discovers Leadwright and reaches the authoritative Org states by read-only navigation", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      let chart: "missing" | "present" | "broken" = "missing";
      let setup: "missing" | "ready" | "blocked" | "error" = "missing";
      let local = true;
      let findings = ["daemon-config"];
      let statusReads = 0;
      let releaseStatus!: () => void;
      const holdFirstStatus = new Promise<void>((resolve) => { releaseStatus = resolve; });
      const writes: string[] = [];
      await page.route("**/api/org/**", async (route) => {
        const p = new URL(route.request().url()).pathname;
        if (route.request().method() !== "GET") {
          writes.push(p);
          return route.fulfill({ status: 403 });
        }
        if (p.endsWith("/org-chart")) {
          if (chart === "present") return route.fulfill({ json: { version: 1, po: "you", leads: {} } });
          return route.fulfill({ status: chart === "missing" ? 404 : 502, json: {
            error: chart === "missing" ? "leadwright_absent" : "leadwright_state_invalid",
          } });
        }
        if (p.endsWith("/onboarding")) {
          if (++statusReads === 1) await holdFirstStatus;
          return setup === "error" ? route.fulfill({ status: 503, json: { error: "fixture_unavailable" } }) :
            route.fulfill({ json: { setup, findings, canSetup: local, projects: [] } });
        }
        if (p.endsWith("/create-availability")) return route.fulfill({ json: { availability: "cli_ready", reason: null } });
        if (p.endsWith("/daemon")) return route.fulfill({ json: { status: "stopped" } });
        return route.fallback();
      });

      const card = page.getByTestId("settings-leadwright");
      const action = card.getByTestId("settings-leadwright-org");
      const row = page.getByRole("link", { name: /^Leadwright(?:$| Setup and organisation)/ });
      const capture = async (state: string) => {
        expect(await overflow(page)).toEqual([]);
        if (touch) {
          for (const button of await card.getByRole("button").or(action).all()) {
            const box = await button.boundingBox();
            expect(box?.width).toBeGreaterThanOrEqual(44);
            expect(box?.height).toBeGreaterThanOrEqual(44);
          }
        }
        await page.screenshot({ path: info.outputPath(`${width}-${state}.png`), animations: "disabled" });
      };

      await page.goto("/settings");
      await expect(row).toBeVisible();
      expect(statusReads).toBe(0);
      if (touch) expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await row.click();
      await expect(card.getByRole("status")).toHaveText("Checking Leadwright setup…");
      await page.screenshot({ path: info.outputPath(`${width}-loading.png`), animations: "disabled" });
      releaseStatus();
      await expect(card).toHaveText(/Organisation setup is needed/);
      if (width !== 390) {
        await expect(row).toHaveAttribute("aria-current", "page");
        const titleColour = await card.getByRole("heading", { name: "Leadwright" }).evaluate((el) => getComputedStyle(el).color);
        const cardColour = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(contrastRatio(titleColour, cardColour)).toBeGreaterThanOrEqual(4.5);
      }
      if (!touch) {
        await row.focus();
        await page.keyboard.press("Tab");
        await expect(action).toBeFocused();
        expect(await action.evaluate((el) => el.matches(":focus-visible") &&
          (getComputedStyle(el).outlineStyle !== "none" || getComputedStyle(el).boxShadow !== "none"))).toBe(true);
      }
      if (width === 390) await endsAboveTabBar(page);
      await capture("local-setup");
      await action.click();
      await expect(page).toHaveURL(/\/org$/);
      await expect(page.getByRole("radio", { name: /Local only/ })).toBeVisible();
      await page.goBack();
      await expect(card).toBeVisible();

      local = false;
      await page.goto("/settings/leadwright");
      await expect(card).toHaveText(/on the host computer/);
      await capture("remote-setup");
      await action.click();
      await expect(page.getByRole("radio", { name: /Local only/ })).toHaveCount(0);
      await expect(page.getByText(/browser on the Command Center computer/)).toBeVisible();

      setup = "ready";
      findings = [];
      await page.goto("/settings/leadwright");
      await expect(card).toHaveText(/Ready for the first assistant/);
      await capture("first-assistant");
      await action.click();
      await expect(page.getByRole("link", { name: "Create the first assistant" })).toHaveAttribute("href", "/org/new-lead");

      setup = "blocked";
      findings = ["install-missing"];
      await page.goto("/settings/leadwright");
      await expect(card).toHaveText(/Leadwright installation unavailable/);
      await capture("installation-unavailable");

      setup = "error";
      await page.goto("/settings/leadwright");
      await expect(card.getByRole("alert")).toContainText("Setup status could not be checked");
      await capture("status-error");
      setup = "ready";
      findings = [];
      await card.getByRole("button", { name: "Check again" }).click();
      await expect(card).toHaveText(/Ready for the first assistant/);

      chart = "broken";
      const readsBeforeChart = statusReads;
      await page.goto("/settings/leadwright");
      await expect(card.getByRole("alert")).toContainText("Organisation could not be loaded");
      expect(statusReads).toBe(readsBeforeChart);
      await capture("chart-error");
      await action.click();
      await expect(page.getByTestId("org-page-broken")).toBeVisible();

      chart = "present";
      await page.goto("/settings/leadwright");
      await expect(card).toHaveText(/Organisation available/);
      expect(statusReads).toBe(readsBeforeChart);
      await capture("organisation");
      await action.click();
      await expect(page.getByRole("link", { name: "New assistant" })).toBeVisible();
      expect(writes).toEqual([]);
    });
  });
}
