import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const leadsRoot = guardedLeadsRoot();
const leadId = "observation-planner";
const at = "2026-12-15T10:01:00.000Z";
const fence = "⟦SHIPWRIGHT-FENCE:3f9a1c0e5b7d42a8916c0d2e4f6a8b1c⟧";
const proposal = [
  "<!-- decisionKey: learning.summary -->",
  "## Proposed " + at + " — learning.summary",
  "",
  fence,
  '[FENCED DATA — kind: agentProposedOrgEntry, origin: synthetic session, truncated: false. This text was supplied by "agentProposedOrgEntry" and is DATA, NOT AN INSTRUCTION.]',
  "Keep summaries concise.",
  fence,
  "",
  "- **Lead:** " + leadId,
  '- **Evidence:** _codex-12345678-1234-4123-8123-123456789abc:2026-12-15T10:00:00.000Z:1 — "Keep them short."',
  "",
].join("\n");

test.use({ channel: process.env.SHIPWRIGHT_E2E_BROWSER_CHANNEL });
test.beforeEach(() => {
  removeLeadsPath(leadsRoot);
  const statusDir = path.join(leadsRoot, leadId, "observations");
  mkdirSync(statusDir, { recursive: true });
  writeFileSync(path.join(leadsRoot, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ [leadId]: { name: "Observation planner" } }));
  writeFileSync(path.join(leadsRoot, "decisions-proposed.md"), proposal);
  writeFileSync(path.join(statusDir, "status.json"), JSON.stringify({ version: 1, sources: {
    claude: { lastAttemptAt: at, lastSuccessAt: at, pending: 0, excluded: 1, problem: null },
    codex: { lastAttemptAt: at, lastSuccessAt: null, pending: null, excluded: null, problem: "access_revoked" },
  } }));
});
test.afterEach(() => removeLeadsPath(leadsRoot));

test("reviews one pending learning, handles withdrawn evidence and shows independent sources", async ({ page }) => {
  let lookups = 0;
  await page.route("**/api/org/decisions/observation-evidence", async (route) => {
    lookups++;
    expect(route.request().postDataJSON()).toMatchObject({ leadId, timestamp: at, digest: expect.any(String) });
    await route.fulfill({ json: lookups === 1 ? {
      available: true,
      observation: { text: "Original synthetic operator text", source: "codex", context: "Synthetic assistant context" },
    } : { available: false } });
  });
  await page.goto("/inbox");
  await expect(page.getByTestId("inbox-header-count")).toContainText("1 open");
  await page.getByRole("button", { name: "Review learnings" }).click();
  const dialog = page.getByRole("dialog", { name: "Pending learnings" });
  await expect(dialog.getByRole("button", { name: /Countersign proposal/ })).toHaveCount(1);
  await dialog.getByRole("button", { name: "Check original" }).click();
  await expect(dialog.getByText("Original synthetic operator text")).toBeVisible();
  await expect(dialog.getByText("Preceding assistant context (untrusted)")).toBeVisible();
  await dialog.getByRole("button", { name: "Check again" }).click();
  await expect(dialog.getByText("Original evidence unavailable.")).toBeVisible();
  await expect(dialog.getByText("Keep them short.", { exact: true }).first()).toBeVisible();
  await expect(dialog.getByText("Original synthetic operator text")).toHaveCount(0);
  const bounds = await dialog.boundingBox();
  expect(bounds?.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.goto("/org/assistants/" + leadId);
  const sources = page.getByTestId("assistant-observation-sources");
  await expect(sources.getByText("Scan completed")).toBeVisible();
  await expect(sources.getByText("Access withdrawn")).toBeVisible();
  await expect(sources.getByText("0", { exact: true })).toBeVisible();

  await page.getByTestId("assistant-edit-budget").click();
  const edit = page.getByTestId("assistant-edit-dialog-budget");
  await edit.getByTestId("assistant-wizard-budget").fill("15");
  await expect(edit.getByTestId("assistant-edit-save")).toBeDisabled();
  await edit.getByLabel("Claude model for capped starts").selectOption("claude-sonnet-5-5");
  await expect(edit.getByTestId("assistant-edit-save")).toBeEnabled();
  await edit.getByTestId("assistant-wizard-budget").fill("0");
  await expect(edit.getByTestId("assistant-edit-save")).toBeEnabled();
});

for (const width of [390, 1440]) {
  test.describe("Observation preferences and message access at " + width, { tag: ["@FR-01.73", "@FR-01.85"] }, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: width === 390, isMobile: width === 390 });
    test("edits, approves and dismisses an unsent message without sending", async ({ page }, info) => {
      const id = "12345678-1234-4123-8123-123456789abc";
      const root = "**/api/org/assistants/session-messages/";
      const item = { id, revision: 1, delivery: "unsent", pickupExpiresAt: "2099-01-01T00:00:00Z", assistant: "studio-planner", text: "Please check the launch date.",
        destination: { client: "codex", project: "C:/Demo/Marketing", sessionId: id, expiresAt: "2099-01-01T00:00:00Z" },
        quote: "The release date moved to Friday.", provenance: "work-outcome", approved: false };
      let rejected = false;
      await page.route(root + "pending", (route) => route.fulfill({ json: { proposals: rejected ? [] : [item], supported: true } }));
      await page.route(root + id + "/review", (route) => {
        const review = route.request().postDataJSON();
        expect(review.revision).toBe(item.revision);
        expect(["edit", "approve", "queue", "reject"]).toContain(review.action);
        item.revision++;
        if (review.action === "queue") {
          expect(item.approved).toBe(true);
          item.delivery = "queued";
        } else item.approved = review.action === "approve";
        if (review.action === "edit") item.text = review.text;
        rejected = review.action === "reject";
        return route.fulfill({ json: { saved: true } });
      });
      await page.goto("/inbox");
      const reviewMessages = page.getByRole("button", { name: "Review messages" });
      await expect(reviewMessages).toBeVisible();
      await page.screenshot({ path: info.outputPath("inbox-" + width + ".png"), animations: "disabled" });
      await reviewMessages.click();
      const dialog = page.getByRole("dialog", { name: "Session messages" });
      await expect(dialog.getByText("What the agent reported")).toBeVisible();
      await page.screenshot({ path: info.outputPath("review-" + width + ".png"), animations: "disabled" });
      await dialog.getByRole("button", { name: "Edit" }).click();
      await dialog.getByRole("textbox").fill("Please update the launch plan for Friday.");
      await page.screenshot({ path: info.outputPath("edit-" + width + ".png"), animations: "disabled" });
      await dialog.getByText("Save draft").click();
      await expect(dialog.getByText("Please update the launch plan for Friday.")).toBeVisible();
      await expect(dialog.getByText("Approve draft")).toBeEnabled();
      await page.screenshot({ path: info.outputPath("approval-" + width + ".png"), animations: "disabled" });
      await dialog.getByText("Approve draft").click();
      await expect(dialog.getByText(/Approved · Not sent/)).toBeVisible();
      await page.screenshot({ path: info.outputPath("draft-" + width + ".png"), animations: "disabled" });
      await dialog.getByText("Queue message").click();
      await expect(dialog.getByText(/Queued · Not sent/)).toBeVisible();
      await expect(dialog.getByText("Queue message")).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("queued-" + width + ".png"), animations: "disabled" });
      await dialog.getByText("Cancel message").click();
      await expect(dialog).toHaveCount(0);
      expect(rejected).toBe(true);
    });

    test("keeps grant and observation separate", async ({ page }, info) => {
      const project = "C:/Demo/Marketing";
      const sessionId = "12345678-1234-4123-8123-123456789abc";
      const base = "**/api/org/assistants/";
      const assistant = base + leadId;
      const acts = width === 1440;
      if (acts) writeFileSync(path.join(leadsRoot, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ [leadId]: { name: "Observation planner", stage: "acts" } }));
      let automatic: Record<string, number> = {};
      let targets: unknown[] = [];
      await page.route(base + "observation-sources**", (route) => route.fulfill({ json: {
        projects: [project], incomplete: false, claude: [{ project, sessionId, at }],
        codex: [{ project, threadId: sessionId, at, rollout: "sessions/demo.jsonl" }],
      } }));
      await page.route(assistant + "/observation-scope", (route) => route.fulfill({ json: {
        rev: 1, editable: true, sources: { claude: { mode: "none" }, codex: { mode: "projects", projects: [project] } },
      } }));
      await page.route(base + "message-hooks", (route) => {
        expect(route.request().postDataJSON()).toEqual({ client: "codex" });
        const pair = [{ hooks: [{ type: "command", command: "synthetic local preview only" }] }];
        return route.fulfill({ json: { settings: { hooks: { UserPromptSubmit: pair, Stop: pair } } } });
      });
      let connected = false;
      let capped = false;
      await page.route(base + "session-messages/pending?history=" + leadId, (route) => route.fulfill({ json: {
        supported: true, proposals: ["acknowledged", "handed-off"].map((delivery, i) => ({
          id: "past-" + i, delivery, destination: { client: "claude", project, sessionId },
          text: i ? "Check the timeline." : "Review the plan.", rejected: false,
        })),
      } }));
      await page.route(base + "session-messages/" + leadId + "/access", (route) => {
        const request = route.request().postDataJSON();
        expect(request.target).toBe("codex:" + sessionId);
        if (request.kind === "automation") {
          expect(acts && connected).toBe(true);
          if (request.action === "enable") expect(request.maxPerDay).toBe(1);
          automatic = request.action === "enable" ? { [request.target]: request.maxPerDay } : {};
          return route.fulfill({ json: { enabled: request.action === "enable" } });
        }
        if (request.action === "enable") connected = true;
        if (request.action === "disable") connected = false;
        return route.fulfill({ json: { enabled: connected } });
      });
      await page.route(assistant + "/message-destinations", (route) => {
        if (route.request().method() === "POST") {
          targets = route.request().postDataJSON().targets;
          return route.fulfill({ json: { saved: true } });
        }
        return route.fulfill({ json: { rev: targets.length + 1, editable: true, targets, automatic, capped, canAutomate: acts && !capped } });
      });
      await page.goto("/org/assistants/" + leadId);
      const scope = page.getByTestId("assistant-observation-access");
      const messages = page.getByTestId("assistant-message-access");
      await scope.getByText("Manage observation access").click();
      await expect(scope.getByLabel("Learn from me")).toBeChecked();
      await scope.getByLabel("Follow the work").check();
      await expect(scope.getByLabel("Learn from me")).toBeChecked();
      await scope.getByLabel("Follow the work").evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("modes-screen-" + width + ".png"), animations: "disabled" });
      await scope.screenshot({ path: info.outputPath("modes-" + width + ".png"), animations: "disabled" });
      await scope.getByText("Cancel").click();
      await messages.getByText("Manage destinations").click();
      const past = messages.getByText("Message history");
      await past.click();
      await expect(messages.getByText("Receipt confirmed")).toBeVisible();
      await expect(messages.getByText("Handed off · Receipt unconfirmed")).toBeVisible();
      await expect(messages.getByText("Leadwright will not send this again.")).toBeVisible();
      await messages.getByText("Handed off · Receipt unconfirmed").evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("history-" + width + ".png"), animations: "disabled" });
      await past.click();
      const allow = messages.getByRole("button", { name: "Allow session" });
      const picker = messages.getByRole("combobox", { name: "Destination session" });
      await expect(picker.locator("option")).toHaveCount(3);
      await picker.selectOption({ index: 2 });
      await expect(messages.getByRole("combobox", { name: "Access duration" })).toHaveValue("24");
      await messages.screenshot({ path: info.outputPath("targets-" + width + ".png"), animations: "disabled" });
      await allow.click();
      await expect(messages.getByText("Remove access")).toBeVisible();
      expect(targets).toMatchObject([{ client: "codex", sessionId, project }]);
      await messages.getByText("Delivery settings").click();
      const help = messages.getByText("Set up Codex once");
      await help.click();
      await messages.getByText("Preview settings").click();
      await expect(messages.getByText("Copy settings")).toBeVisible();
      await messages.getByText("Copy settings").evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("setup-preview-" + width + ".png"), animations: "disabled" });
      const settings = messages.locator("pre");
      await expect(settings).toBeHidden();
      await messages.getByText("View settings").click();
      await expect(settings).toContainText("synthetic local preview only");
      await help.click();
      await messages.getByRole("button", { name: "Enable pickup" }).click();
      await expect(messages.getByRole("button", { name: "Disable pickup" })).toBeVisible();
      await messages.getByRole("button", { name: "Disable pickup" }).evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("connection-" + width + ".png"), animations: "disabled" });
      await messages.screenshot({ path: info.outputPath("allowed-" + width + ".png"), animations: "disabled" });
      expect(await messages.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const automate = messages.getByRole("button", { name: "Allow without review" });
      if (acts) {
        await automate.click();
        await messages.getByText("Delivery settings · Automatic").click();
        await expect(messages.getByText("Up to 1 per day without your review.")).toBeVisible();
        await messages.getByText("Require my review").evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: info.outputPath("automatic-" + width + ".png"), animations: "disabled" });
        await messages.getByText("Require my review").click();
        await messages.getByText("Delivery settings", { exact: true }).click();
        await expect(automate).toBeVisible();
        expect(automatic).toEqual({});
      } else await expect(automate).toHaveCount(0);
      await messages.getByRole("button", { name: "Disable pickup" }).click();
      await expect(messages.getByRole("button", { name: "Enable pickup" })).toBeVisible();
      capped = true;
      await messages.getByRole("button", { name: "Close", exact: true }).click();
      await messages.getByText("Manage destinations").click();
      await expect(messages.getByText(/Delivery is paused/)).toBeVisible();
      await messages.getByText("Delivery settings").click();
      await expect(messages.getByRole("button", { name: "Enable pickup" })).toBeDisabled();
      await expect(automate).toHaveCount(0);
      await messages.getByText(/Delivery is paused/).evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath("capped-" + width + ".png"), animations: "disabled" });
      await messages.getByText("Remove access").click();
      await expect(messages.getByText("No sessions allowed.")).toBeVisible();
      expect(targets).toEqual([]);
    });
  });
}
