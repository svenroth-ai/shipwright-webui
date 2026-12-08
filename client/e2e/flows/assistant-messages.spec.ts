/*
 * Messages between assistants — real-browser check (FR-01.71, assistant-sessions WU 7, AS-17 / AS-19). Runs through
 * the isolated stack (npm run test:e2e): HOME is a fresh temp dir, and `<leads>/leadwright.json` is this file's own
 * fixture, seeded and removed per test.
 *
 * What only a browser can show: both assistants' pages list a message under "Doing now"; a held message is an
 * Inbox item that shows its text and recipient with the three actions visible at 375 px; Approve calls the approve
 * route and touches no session; and, with no Leadwright checkout (the isolated stack has none, so the message text
 * cannot be read), Approve stays switched off rather than approving the message unseen. The isolated stack runs no
 * Leadwright CLI, so the messages read and the text are answered in the browser; the CLI round trip is the
 * server's own tests (org-messages.test.ts).
 */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const AT = "2026-12-02T10:00:00Z";

function writeState() {
  const doc = JSON.parse(leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes" }, writer: { name: "Content writer", stage: "acts" } }));
  doc.messages = { "msg-1": { rev: 1, from: "planner", to: "writer", text: "Can we publish like this?", at: AT, round: 1, state: "proposed" } };
  doc.items = { "item-m": { rev: 1, kind: "message", assistant: "planner", ref: "msg-1", at: AT, state: "open", reason: "held: a proposes assistant" } };
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
}

const MESSAGES = {
  messages: [{ id: "msg-1", fromId: "planner", fromName: "Content planner", toId: "writer", toName: "Content writer", about: null, text: "Can we publish like this?", at: AT, round: 1, state: "proposed" }],
  total: 1,
};

test.describe("Messages between assistants (assistant-sessions WU 7)", () => {
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("both assistants' pages list the message under Doing now, in the right direction", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await page.route("**/api/org/leads/*/messages", (route) => route.fulfill({ json: MESSAGES }));
    await page.goto("/org/assistants/planner");
    await expect(page.getByTestId("assistant-message-msg-1")).toContainText("Message to Content writer");
    await page.goto("/org/assistants/writer");
    await expect(page.getByTestId("assistant-message-msg-1")).toContainText("Message from Content planner");
  });

  test.describe("at a 375 px phone width", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    // @covers FR-01.71
    test("a held message in the Inbox shows its text and recipient; Approve calls the approve route and touches no session", async ({ page }) => {
      removeLeadsPath(LEADS_ROOT);
      writeState();
      const sessionTraffic: string[] = [];
      page.on("request", (r) => {
        if (r.url().includes("/api/terminal")) sessionTraffic.push(r.url());
      });
      await page.route("**/api/org/assistant-items", (route) =>
        route.fulfill({
          json: {
            items: [
              { itemId: "item-m", kind: "message", assistantId: "planner", assistantName: "Content planner", at: AT, reason: "held: a proposes assistant", outputName: null, sessionTaskId: null, messageText: "Can we publish like this?", messageToName: "Content writer" },
            ],
          },
        }),
      );
      let approved = 0;
      await page.route("**/api/org/items/item-m/approve", (route) => {
        approved++;
        return route.fulfill({ json: { id: "item-m", kind: "message", state: "approved", result: null, outputStatus: null } });
      });
      await page.goto("/inbox");
      const row = page.getByTestId("inbox-assistant-item-item-m");
      await expect(row).toContainText("wants to send a message to Content writer");
      await expect(page.getByTestId("inbox-assistant-item-message-item-m")).toHaveText("Can we publish like this?");
      // iterate-2026-12-08-5-inbox: a phone keeps the actions behind the three dots.
      await page.getByTestId("inbox-row-item-m-more").click();
      for (const verb of ["approve", "decline", "discuss"]) await expect(page.getByTestId(`inbox-row-item-m-menu-${verb}`)).toBeVisible();
      await page.getByTestId("inbox-row-item-m-menu-approve").click();
      await expect.poll(() => approved).toBe(1);
      expect(sessionTraffic).toEqual([]);
    });
  });

  // @covers FR-01.71
  test("with the message text unreadable (no Leadwright CLI here) Approve stays off and says why", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-assistant-item-item-m")).toBeVisible();
    await expect(page.getByTestId("inbox-assistant-item-actions-item-m-approve")).toBeDisabled();
    await expect(page.getByTestId("inbox-assistant-item-actions-item-m-note")).toContainText("could not be read");
  });
});
