import { expect, test } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { overflow } from "../helpers/settings-measure";

const root = guardedLeadsRoot();
const file = path.join(root, "principal.md");
const protectedText = "## Learnings approved by the operator\n\n- Prefer short release notes.\n";

for (const [width, height, touch] of [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const) {
  test.describe("Shared profile at " + width, { tag: "@FR-01.71" }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });

    test.beforeEach(() => {
      removeLeadsPath(root);
      const secretsDir = path.join(root, "fixture-secrets");
      mkdirSync(secretsDir, { recursive: true });
      writeFileSync(path.join(secretsDir, "operator.secret"), "x".repeat(43), "utf8");
      writeFileSync(path.join(root, "daemon-config.json"), JSON.stringify({ leadsRoot: root, secretsDir }));
      writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ planner: { name: "Studio planner", stage: "watches" } }));
    });

    test.afterEach(() => removeLeadsPath(root));

    test("creates the optional profile and preserves a later approved learning", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("**/api/org/assistants/daemon", (route) => route.fulfill({ json: { status: "stopped" } }));
      await page.goto("/org");
      const edit = page.getByTestId("org-principal-edit");
      await edit.click();
      const dialog = page.getByTestId("org-principal-editor");
      const intro = dialog.getByText(/There is no shared profile yet/);
      await expect(intro).toBeVisible();
      const input = dialog.getByRole("textbox", { name: "Profile text" });
      const introBox = (await intro.boundingBox())!;
      const inputBox = (await input.boundingBox())!;
      expect(inputBox.y - (introBox.y + introBox.height)).toBeLessThan(72);
      await input.fill("# Studio profile\n\nUse plain language.\n");
      const create = dialog.getByRole("button", { name: "Create profile" });
      if (touch) expect((await create.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect(await overflow(page)).toEqual([]);
      await page.screenshot({ path: info.outputPath("create-profile.png"), animations: "disabled" });
      await create.click();
      await expect(dialog.getByRole("status")).toHaveText("Shared profile saved.");
      expect(readFileSync(file, "utf8")).toContain("Use plain language.");

      // Simulate a completed promotion after the editor loaded its revision.
      await input.fill("Draft for the studio.");
      writeFileSync(file, "# Studio profile\n\n" + protectedText);
      await dialog.getByRole("button", { name: "Save profile" }).click();
      await expect(dialog.getByRole("alert")).toContainText("Your draft is still here.");
      await expect(input).toHaveValue("Draft for the studio.");
      expect(readFileSync(file, "utf8")).toContain(protectedText);
      await dialog.getByRole("button", { name: "Load current profile" }).click();
      await page.getByTestId("org-principal-discard").getByRole("button", { name: "Discard draft" }).click();
      await expect(input).toHaveValue("# Studio profile\n\n");
      const label = (await dialog.locator("label").filter({ has: input }).boundingBox())!;
      expect((await input.boundingBox())!.y - label.y).toBeLessThan(40);
      await dialog.getByText("Approved learnings (read only)").click();
      await expect(dialog.getByText(/Prefer short release notes/)).toBeVisible();
      await page.screenshot({ path: info.outputPath("approved-learnings.png"), animations: "disabled" });
      await input.fill("# Studio profile\n\nUse plain language.\n\n");
      await dialog.getByRole("button", { name: "Save profile" }).click();
      await expect(dialog.getByRole("status")).toHaveText("Shared profile saved.");
      expect(readFileSync(file, "utf8")).toBe("# Studio profile\n\nUse plain language.\n\n" + protectedText);
      await dialog.getByRole("button", { name: "Close editor" }).click();
      await page.getByTestId("org-shared-doc-view-principal.md").click();
      await expect(page.getByTestId("org-doc-viewer-modal")).toContainText("Use plain language.");
    });
  });
}
