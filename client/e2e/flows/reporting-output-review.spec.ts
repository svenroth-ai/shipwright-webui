import { expect, test, type Locator } from "@playwright/test";
import { contrastRatio } from "../helpers/contrast";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const root = guardedLeadsRoot();
const state = path.join(root, LEADWRIGHT_STATE_FILE);
const shots = process.env.SW_SHOT_DIR;
const at = "2026-12-20T08:00:00Z";

async function expectReadable(locator: Locator) {
  const [fg, bg] = await locator.evaluate((element) => {
    let surface = element;
    while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
    return [getComputedStyle(element).color, getComputedStyle(surface).backgroundColor];
  });
  expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
}

function seed() {
  const doc = JSON.parse(leadwrightStateJson({
    product: { name: "Product owner", stage: "proposes" },
    development: { name: "Development lead", reports_to: "product", stage: "proposes" },
    frontend: { name: "Frontend assistant", reports_to: "development", stage: "watches" },
  }));
  doc.assistants.development.approver = "product";
  doc.outputs = {
    "out-release": { rev: 1, assistant: "development", name: "Release plan", ref: "release.md", status: "proposed", at },
    "out-rollout": { rev: 1, assistant: "development", name: "Rollout checklist", ref: "rollout.md", status: "proposed", at },
  };
  doc.items = {
    original: { rev: 1, kind: "output_approval", assistant: "development", ref: "out-release", state: "open", at },
    reject: { rev: 1, kind: "assistant_rejection", assistant: "product", ref: "out-release", state: "open", at, sessionTaskId: "demo-review-task", reason: "The rollback steps need a named owner." },
    approve: { rev: 1, kind: "assistant_approval", assistant: "product", ref: "out-rollout", state: "open", at, sessionTaskId: "demo-review-task", reason: "The checklist covers staging and verification." },
  };
  mkdirSync(root, { recursive: true });
  const save = () => writeFileSync(state, JSON.stringify(doc), "utf8");
  save();
  return { doc, save };
}

test.afterEach(() => removeLeadsPath(root));

for (const { width, height } of [{ width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }, { width: 1440, height: 900 }]) {
  test(`reporting and recommendation decisions at ${width}px`, async ({ browser }) => { // @covers FR-01.71
    const { doc, save } = seed();
    const touch = width < 1440;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    try {
      const page = await context.newPage();
      let rejected = 0;
      await page.route("**/api/org/items/reject/confirm-rejection", async (route) => {
        expect(route.request().postDataJSON()).toEqual({ rev: 1 });
        rejected++;
        doc.outputs["out-release"].status = "rejected";
        doc.outputs["out-release"].reason = doc.items.reject.reason;
        doc.items.reject.state = "approved";
        doc.items.original.state = "declined";
        save();
        await route.fulfill({ json: { id: "reject", kind: "assistant_rejection", state: "approved", outputStatus: "rejected", result: "rejected" } });
      });
      await page.goto("/inbox");
      await expect(page.getByTestId("inbox-assistant-item-approve")).toContainText("recommends approving");
      await page.getByTestId("inbox-assistant-item-title-reject").click();
      const actions = page.getByTestId("inbox-assistant-item-detail-actions-reject");
      await expect(actions).toBeVisible();
      const details = page.getByTestId("inbox-assistant-item-detail-reject");
      const reason = details.getByText("The rollback steps need a named owner.");
      await expect(reason).toBeVisible();
      await expectReadable(details.getByRole("heading", { name: "Release plan" }));
      await expectReadable(reason);
      await expectReadable(details.getByText("Received"));
      await expect(details.locator(".detail-facts")).toHaveCSS("background-color", "rgb(43, 40, 37)");
      const reject = actions.getByRole("button", { name: "Reject output" });
      await reject.click();
      const confirm = page.getByTestId("inbox-assistant-item-detail-actions-reject-reject");
      await expect(confirm).toBeVisible();
      const confirmReject = confirm.getByRole("button", { name: "Reject output" });
      await expect(confirmReject).toHaveCSS("color", "rgb(255, 180, 171)");
      await expectReadable(confirmReject);
      if (shots) await page.screenshot({ path: path.join(shots, String(width), "reject-output.png"), animations: "disabled" });
      await confirm.getByRole("button", { name: "Cancel" }).click();
      expect(rejected).toBe(0);
      if (touch) await reject.tap();
      else {
        await reject.focus();
        await page.keyboard.press("Enter");
      }
      await confirm.getByRole("button", { name: "Reject output" }).click();
      await expect(page.getByTestId("inbox-assistant-item-reject")).toHaveCount(0);
      await expect(page.getByTestId("inbox-assistant-item-original")).toHaveCount(0);
      expect(rejected).toBe(1);

      await page.route("**/api/org/leads/development/settings/reporting", async (route) => {
        expect(route.request().postDataJSON()).toEqual({ rev: 1, change: { reportsTo: null } });
        Object.assign(doc.assistants.development, { rev: 2, reports_to: null, approver: "you" });
        doc.items.approve.state = "gone";
        save();
        await route.fulfill({ json: { id: "development", rev: 2, changed: true } });
      });
      await page.goto("/org/assistants/development");
      await page.getByRole("radio", {name:"Settings",exact:true}).click();
      const settings = page.getByTestId("assistant-settings");
      await settings.getByTestId("assistant-edit-reports-to").click();
      const editor = page.getByTestId("assistant-edit-dialog-reporting");
      await expect(editor.getByLabel("Reports to")).toHaveAttribute("data-value", "product");
      const chooser = editor.getByLabel("Reports to");
      if (touch) await chooser.tap();
      else await chooser.press("Enter");
      await expect(page.getByRole("menuitemradio", { name: "You", exact: true })).toBeVisible();
      await expect(page.getByRole("menuitemradio", { name: "Frontend assistant" })).toHaveCount(0);
      if (shots) await page.screenshot({ path: path.join(shots, String(width), "reporting-menu.png"), animations: "disabled" });
      if (touch) await page.getByRole("menuitemradio", {name:"You",exact:true}).tap();
      else await page.getByRole("menuitemradio", {name:"You",exact:true}).press("Enter");
      await expect(editor).toHaveCSS("background-color", "rgb(237, 234, 231)");
      await expectReadable(editor.getByText("Reports to", { exact: true }));
      await expectReadable(editor.getByRole("button", { name: "Save" }));
      if (touch) await expect(editor.locator("form > :last-child")).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
      if (shots) await page.screenshot({ path: path.join(shots, String(width), "reporting-line.png"), animations: "disabled" });
      await editor.getByRole("button", { name: "Save" }).click();
      await expect(editor).toHaveCount(0);
      await expect(settings.getByRole("button",{name:"Edit reports to"})).toContainText("You");
      await expect(settings.getByRole("button",{name:"Edit approved by"})).toContainText("You");
    } finally {
      await context.close();
    }
  });
}
