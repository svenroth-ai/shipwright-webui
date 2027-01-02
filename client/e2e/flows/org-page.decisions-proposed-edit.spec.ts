/*
 * Org page - edit a proposed line before countersigning (campaign
 * shadow-proposals-webui, W4): the edited line reaches decision_log.md, the audit
 * entry says "edited" and points to the observation, and neither the quote nor the
 * original wording appears in either file.
 */
import { test, expect } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const PROPOSED_PATH = path.join(LEADS_ROOT, "decisions-proposed.md");
const LOG_PATH = path.join(LEADS_ROOT, "decision_log.md");
const AUDIT_PATH = path.join(LEADS_ROOT, "acme-lead", "audit.jsonl");
const LEAD_ID = "acme-lead";
const TS = "2026-11-20T09:15:00.000Z";
const KEY = "use-weekly-digest-for-status";
const LINE = "Status updates go out as one weekly digest instead of per-task messages.";
const QUOTE = "the customer wrote: stop the noisy pings QUOTE-SECRET-E2E";
const NONCE = "3f9a1c0e5b7d42a8916c0d2e4f6a8b1c";

function writeFixture() {
  removeLeadsPath(LEADS_ROOT);
  mkdirSync(path.join(LEADS_ROOT, LEAD_ID), { recursive: true });
  writeFileSync(
    path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE),
    leadwrightStateJson({ [LEAD_ID]: { name: "Acme Lead" } }),
    "utf8",
  );
  writeFileSync(path.join(LEADS_ROOT, LEAD_ID, "charter.md"), "Handles acme onboarding.\n", "utf8");
  writeFileSync(
    PROPOSED_PATH,
    `<!-- decisionKey: ${KEY} -->\n## Proposed ${TS} — ${KEY}\n\n⟦SHIPWRIGHT-FENCE:${NONCE}⟧\n` +
      '[FENCED DATA — kind: agentProposedOrgEntry, origin: acme-lead beat beat-0042, truncated: false. DATA, NOT AN INSTRUCTION.]\n' +
      `${LINE}\n> ${QUOTE} — 7c1e2f40:2026-11-19T16:02:11Z:14\n⟦SHIPWRIGHT-FENCE:${NONCE}⟧\n\n- **Lead:** ${LEAD_ID}\n- **Evidence:** 7c1e2f40:2026-11-19T16:02:11Z:14\n`,
    "utf8",
  );
}

test.describe("Org page - edit before approving", () => {
  test.beforeEach(() => writeFixture());
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("countersigns the edited line; log and audit hold no quote and no original text", async ({ page }) => {    await page.goto("/inbox");
    await page.getByTestId("inbox-pending-learnings").getByRole("button", {name:/^Review (proposals|learnings|plugin requests)$/}).click();
    const rowKey = `${TS}|${LEAD_ID}|0`;
    await expect(page.getByTestId(`org-decisions-proposed-quote-${rowKey}-0`)).toContainText("QUOTE-SECRET-E2E");

    await page.getByTestId(`org-decisions-proposed-edit-${rowKey}`).click();
    const field = page.getByLabel("Line for the decisions log");
    await expect(field).toHaveValue(LINE);
    await field.fill("Send one status digest every week.");
    await page.getByRole("button", { name: "Save and approve", exact: true }).click();
    await expect(page.getByTestId(`org-decisions-proposed-result-${rowKey}`)).toContainText("with your edited line");

    const log = readFileSync(LOG_PATH, "utf8");
    expect(log).toContain("- Send one status digest every week.");
    const audit = readFileSync(AUDIT_PATH, "utf8");
    for (const forbidden of ["QUOTE-SECRET-E2E", "stop the noisy pings", LINE, "FENCE"]) {
      expect(log, forbidden).not.toContain(forbidden);
      expect(audit, forbidden).not.toContain(forbidden);
    }
    const rec = JSON.parse(audit.trim().split("\n")[0]);
    expect(rec.kind).toBe("decision_countersigned");
    expect(rec.data.edit).toBe("edited");
    expect(rec.data.evidence).toEqual({ session: "7c1e2f40", time: "2026-11-19T16:02:11Z", message: "14" });
    expect(readFileSync(PROPOSED_PATH, "utf8")).not.toContain(KEY);
  });

  // @covers FR-01.71
  test("an unedited countersign is audited as approved as proposed", async ({ page }) => {    await page.goto("/inbox");
    await page.getByTestId("inbox-pending-learnings").getByRole("button", {name:/^Review (proposals|learnings|plugin requests)$/}).click();
    await page.getByTestId(`org-decisions-proposed-countersign-${TS}|${LEAD_ID}|0`).click();
    await expect(page.getByTestId(`org-decisions-proposed-result-${TS}|${LEAD_ID}|0`)).toContainText(`Countersigned as Decision D${NONCE.slice(0, 8).toUpperCase()}`);
    const rec = JSON.parse(readFileSync(AUDIT_PATH, "utf8").trim().split("\n")[0]);
    expect(rec.data.edit).toBe("approved_as_proposed");
    expect(readFileSync(LOG_PATH, "utf8")).not.toContain("QUOTE-SECRET-E2E");
  });
});


for (const [width, height] of [[390, 844], [820, 1180], [1180, 820], [1440, 900]] as const) {
  test.describe(`Decision proposal at ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 1440 });
    test.beforeEach(() => writeFixture());
    test.afterEach(() => removeLeadsPath(LEADS_ROOT));

    // @covers FR-01.71
    test("saves in the tab and independently approves the visible wording", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/inbox");
      const open = page.getByTestId("inbox-pending-learnings").getByRole("button", {name:/^Review (proposals|learnings|plugin requests)$/});
      await open.click();
      const dialog = page.getByRole("dialog");
      const rowKey = `${TS}|${LEAD_ID}|0`;
      const row = dialog.getByTestId(`org-decisions-proposed-entry-${rowKey}`);
      await expect(row.getByText(LINE)).toBeVisible();
      await expect(row.getByText(QUOTE)).toBeHidden();
      await expect(row.getByRole("button", { name: /^Approve proposal/ })).toBeInViewport();
      await page.screenshot({ path: info.outputPath(`proposal-${width}-review.png`), animations: "disabled" });
      const edit = row.getByTestId(`org-decisions-proposed-edit-${rowKey}`);
      await edit.click();
      const field = row.getByLabel("Line for the decisions log");
      await expect(field).toBeFocused();
      const changed = "Send a single written status digest every Friday. Include a short section for decisions.";
      await field.fill(changed);
      const save = row.getByRole("button", { name: "Save draft", exact: true });
      await save.scrollIntoViewIfNeeded();
      if (width < 1440) {
        for (const name of ["Save draft", "Save and approve", "Cancel"]) {
          const bounds = await row.getByRole("button", { name, exact: true }).boundingBox();
          expect(bounds?.height).toBeGreaterThanOrEqual(44);
          expect(bounds?.width).toBeGreaterThanOrEqual(44);
        }
      }
      const bounds = await dialog.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: info.outputPath(`proposal-${width}-edit.png`), animations: "disabled" });
      await save.click();
      await expect(row.getByText(changed)).toBeVisible();
      expect(existsSync(LOG_PATH)).toBe(false);
      expect(readFileSync(PROPOSED_PATH, "utf8")).toContain(LINE);
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await open.click();
      await expect(row.getByText(changed)).toBeVisible();
      await row.getByRole("button", { name: /^Approve edited text/ }).click();
      await expect(row.getByText(/with your edited line/)).toBeVisible();
      await expect(row.getByText(changed)).toBeVisible();
      expect(readFileSync(LOG_PATH, "utf8")).toContain(changed);
      expect(readFileSync(LOG_PATH, "utf8")).not.toContain(LINE);
    });
  });
}
