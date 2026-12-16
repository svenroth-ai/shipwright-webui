import { expect, test } from "@playwright/test";
import { overflow } from "../helpers/settings-measure";

const sizes = [
  { width: 390, height: 844, touch: true },
  { width: 820, height: 1180, touch: true },
  { width: 1180, height: 820, touch: true },
  { width: 1440, height: 900, touch: false },
];

for (const { width, height, touch } of sizes) {
  test.describe("Leadwright folders " + width, { tag: ["@FR-01.73"] }, () => {
    test.use({ hasTouch: touch, isMobile: width === 390, viewport: { width, height } });

    test("registers an unlisted project and later adds folders with local operator intent", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      let ready = false;
      let local = true;
      let response: "invalid" | "uncertain" | "ready" = "ready";
      const writes: { path: string; body: unknown }[] = [];
      await page.route("**/api/org/**", async (route) => {
        const { pathname } = new URL(route.request().url());
        const method = route.request().method();
        if (pathname.endsWith("/org-chart")) return route.fulfill({ status: 404, json: { error: "leadwright_absent" } });
        if (pathname.endsWith("/onboarding") && method === "GET") return route.fulfill({
          json: { setup: ready ? "ready" : "missing", findings: [], canSetup: local,
            projects: local ? [{ id: "known", name: "Registered Studio" }] : [] },
        });
        if (pathname.endsWith("/onboarding") || pathname.endsWith("/onboarding/extend")) {
          expect(route.request().headers()["x-shipwright-client"]).toBe("wizard");
          writes.push({ path: pathname, body: route.request().postDataJSON() });
          if (pathname.endsWith("/extend") && response === "invalid") {
            return route.fulfill({ status: 400, json: { error: "invalid_setup" } });
          }
          if (pathname.endsWith("/extend") && response === "uncertain") {
            return route.fulfill({ json: { setup: "blocked", findings: ["setup-call-failed"] } });
          }
          ready = true;
          return route.fulfill({ json: { setup: "ready", findings: [] } });
        }
        if (pathname.endsWith("/create-availability")) return route.fulfill({ json: { availability: "cli_ready", reason: null } });
        if (method !== "GET") throw new Error("Unexpected write in the synthetic onboarding journey");
        return route.fallback();
      });

      await page.goto("/org");
      await page.getByRole("radio", { name: /^Local only/ }).check();
      await page.getByRole("checkbox", { name: "Registered Studio" }).check();
      const additionalProjects = page.getByLabel("Additional local project folders");
      await additionalProjects.fill("C:/Projects/Shipwright");
      const init = page.getByRole("button", { name: "Set up Leadwright", exact: true });
      expect(writes).toEqual([]);
      expect(await overflow(page)).toEqual([]);
      if (touch) expect((await init.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: info.outputPath("setup.png"), fullPage: true, animations: "disabled" });
      await init.click();
      await expect(page.getByRole("link", { name: "Create the first assistant" })).toBeVisible();
      expect(writes).toEqual([{
        path: "/api/org/assistants/onboarding",
        body: { projectIds: ["known"], projectFolders: ["C:/Projects/Shipwright"], skillRoots: [], syncRoots: [], localOnly: true },
      }]);

      await page.goto("/settings/leadwright");
      const open = page.getByRole("button", { name: "Add skill and project folders" });
      if (!touch) {
        await open.focus();
        await page.keyboard.press("Enter");
      } else {
        expect((await open.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await open.tap();
      }
      const form = page.getByRole("form", { name: "Add skill and project folders" });
      const add = form.getByRole("button", { name: "Add folders" });
      await expect(add).toBeDisabled();
      const skillRoots = form.getByLabel("Additional skill search folders");
      await skillRoots.fill("C:/Skills/Studio");
      await additionalProjects.fill("C:/Projects/Handover");
      await form.getByRole("checkbox", { name: "Registered Studio" }).check();
      await expect(add).toBeEnabled();
      expect(writes).toHaveLength(1);
      expect(await overflow(page)).toEqual([]);
      if (touch) {
        const box = await add.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({ path: info.outputPath("add-folders.png"), fullPage: true, animations: "disabled" });
      if (!touch) {
        response = "invalid";
        await add.click();
        await expect(form.getByRole("alert")).toContainText("Use full local folder paths");
        await expect(add).toBeEnabled();
        response = "uncertain";
        await add.click();
        await expect(form.getByRole("alert")).toContainText("did not confirm the request");
        await expect(add).toBeDisabled();
        await form.getByRole("button", { name: "Check again" }).click();
        await expect(add).toBeEnabled();
        await expect(skillRoots).toHaveValue("C:/Skills/Studio");
        response = "ready";
      }
      await add.click();
      await expect(form.getByRole("status")).toContainText("restart it in Org");
      await expect(skillRoots).toHaveValue("");
      expect(writes.at(-1)).toEqual({
        path: "/api/org/assistants/onboarding/extend",
        body: { skillRoots: ["C:/Skills/Studio"], projectIds: ["known"], projectFolders: ["C:/Projects/Handover"] },
      });
      expect(writes).toHaveLength(touch ? 2 : 4);
      await page.screenshot({ path: info.outputPath("saved.png"), fullPage: true, animations: "disabled" });

      local = false;
      await page.goto("/settings/leadwright");
      await open.click();
      await expect(form).toContainText("on the host computer");
      await expect(add).toHaveCount(0);
      expect(writes).toHaveLength(touch ? 2 : 4);
    });
  });
}
