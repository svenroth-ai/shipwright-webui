/*
 * Approve, Decline, Discuss on an assistant's item — real-browser check
 * (FR-01.71, assistant-sessions WU 14D, AS-19). Runs through the isolated
 * stack (npm run test:e2e): HOME is a fresh temp dir, and
 * `<leads>/leadwright.json` is this file's own fixture, seeded and removed per
 * test.
 *
 * What only a browser can show: where the three actions are. Changed by
 * iterate-2026-12-08-5-inbox (FR-01.71.AC53): the Inbox no longer shows them at
 * rest. A phone keeps them behind the three-dot button, a mouse sees them on the
 * row it points at. Changed by iterate-2026-12-08-7-org: the assistant page uses
 * the same row, so it behaves like the Inbox;
 * and a decision never touches a session (no terminal request, no
 * WebSocket). The isolated stack configures no Leadwright checkout, so the
 * Approve POST is answered here in the browser; the CLI round trip is the
 * server's own tests.
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const AT = "2026-12-02T10:00:00Z";
const TASK = "7d3f0c2a-1b4e-4c5d-9e8f-0a1b2c3d4e5f";

function writeState(itemState: "open" | "approved" = "open") {
  const doc = JSON.parse(leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes" } }));
  doc.outputs = { "out-1": { rev: 2, assistant: "planner", name: "Content plan, week 49", ref: "plans/week-49.md", status: "proposed", at: AT } };
  doc.items = { "item-1": { rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: itemState, sessionTaskId: TASK } };
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
}

async function expectThreeVisible(page: Page, base: string) {
  for (const verb of ["approve", "decline", "discuss"]) {
    await expect(page.getByTestId(`${base}-${verb}`)).toBeVisible();
  }
}

test.describe("Assistant item actions (assistant-sessions WU 14D)", () => {
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  test.describe("at a 375 px phone width", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    // @covers FR-01.71
    test("the Inbox menu and assistant full detail both offer Approve, Decline and Discuss", async ({ page }) => {
      removeLeadsPath(LEADS_ROOT);
      writeState();
      await page.goto("/inbox");
      await expect(page.getByTestId("inbox-assistant-item-item-1")).toBeVisible();
      await page.getByTestId("inbox-row-item-1-more").click();
      await expectThreeVisible(page, "inbox-row-item-1-menu");
      await page.goto("/org/assistants/planner");
      await expect(page.getByTestId("assistant-waiting").getByRole("button", { name: "Review output" })).toBeVisible();
      await expect(page.getByTestId("inbox-assistant-item-actions-item-1-approve")).toHaveCount(0);
      await page.getByTestId("inbox-assistant-item-title-item-1").click();
      await expectThreeVisible(page, "inbox-assistant-item-detail-actions-item-1");
    });
  });

  // @covers FR-01.71
  test("on a wide desktop the actions appear on the row under the pointer", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await page.setViewportSize({ width: 1366, height: 860 });
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-assistant-item-item-1")).toBeVisible();
    await page.mouse.move(2, 2);
    await expect(page.getByTestId("inbox-assistant-item-actions-item-1-approve")).toBeHidden();
    await page.getByTestId("inbox-assistant-item-item-1").hover();
    await expectThreeVisible(page, "inbox-assistant-item-actions-item-1");
  });

  // @covers FR-01.71
  test("Approve decides the item and touches no session; Discuss opens exactly its session", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    const sessionTraffic: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/terminal")) sessionTraffic.push(r.url());
    });
    // The terminal socket is `/api/terminal/:id/ws` (Vite's own HMR socket is not a session).
    page.on("websocket", (ws) => {
      if (ws.url().includes("/api/terminal")) sessionTraffic.push(ws.url());
    });
    await page.route("**/api/org/items/item-1/approve", async (route) => {
      expect(route.request().method()).toBe("POST");
      writeState("approved"); // what Leadwright would have written
      await route.fulfill({ json: { id: "item-1", kind: "output_approval", state: "approved", result: "approved", outputStatus: "approved" } });
    });
    await page.goto("/inbox");
    await page.getByTestId("inbox-assistant-item-item-1").hover();
    await page.getByTestId("inbox-assistant-item-actions-item-1-approve").click();
    await expect(page.getByTestId("inbox-assistant-item-item-1")).toBeHidden();
    expect(sessionTraffic).toEqual([]);

    writeState();
    await page.reload();
    await page.getByTestId("inbox-assistant-item-item-1").hover();
    await page.getByTestId("inbox-assistant-item-actions-item-1-discuss").click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}\\?.*pane=terminal`));
  });
});


// @covers FR-01.87
for (const [width,height,touch] of [[390,844,true],[1440,900,false]] as const) {
  test.describe("Exact-version Inbox decision "+width,()=>{
    test.use({viewport:{width,height},hasTouch:touch,isMobile:touch});
    test.afterEach(()=>removeLeadsPath(LEADS_ROOT));
    test("reviews current content, shows changed refusal and keeps the original item until an explicit new decision",async({page},info)=>{
      removeLeadsPath(LEADS_ROOT);
      writeState();
      const version={kind:"file",sha256:"a".repeat(64),bytes:42};
      let changed=false;
      let approved=false;
      await page.route("**/api/org/assistant-items",route=>route.fulfill({json:{items:approved?[]:[{
        itemId:"item-1",rev:1,kind:"output_approval",assistantId:"planner",assistantName:"Content planner",
        at:AT,reason:null,outputName:"Content plan, week 49",outputVersion:version,sessionTaskId:TASK,
        messageText:null,messageToName:null,watcher:null,work:null,decidedBy:null,consentText:null,
      }]}}));
      await page.route("**/api/org/items/item-1/output-version",route=>route.fulfill({json:{integrity:changed?"changed":"current",usable:false,sha256:version.sha256}}));
      const seen:unknown[]=[];
      await page.route("**/api/org/items/item-1/approve",route=>{
        seen.push(route.request().postDataJSON());
        if(changed)return route.fulfill({status:412,json:{error:"conflict",reason:"output-version-changed"}});
        approved=true;writeState("approved");
        return route.fulfill({json:{id:"item-1",kind:"output_approval",state:"approved",result:"approved",outputStatus:"approved"}});
      });
      await page.goto("/inbox");
      await page.getByTestId("inbox-assistant-item-title-item-1").click();
      const detail=page.getByTestId("inbox-assistant-item-detail-item-1");
      await expect(detail.getByText("The file matches the submitted version.")).toBeVisible();
      await detail.getByText("The file matches the submitted version.").scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath("output-version-current.png"),animations:"disabled"});
      changed=true;
      // File changes after the displayed check. The decision route must revalidate.
      await detail.getByTestId("inbox-assistant-item-detail-actions-item-1-approve").click();
      await expect(detail.getByText(/This version was not approved/)).toBeVisible();
      await expect(detail.getByText("The file changed. A new submission is needed.")).toBeVisible();
      await expect(detail.getByTestId("inbox-assistant-item-detail-actions-item-1-approve")).toBeDisabled();
      expect(seen).toEqual([{rev:1}]);
      await page.screenshot({path:info.outputPath("output-version-changed.png"),animations:"disabled"});
      // A fresh page after restoring a verified synthetic fixture still requires an explicit decision.
      changed=false;
      await page.reload();
      await page.getByTestId("inbox-assistant-item-title-item-1").click();
      await expect(page.getByText("The file matches the submitted version.")).toBeVisible();
      await page.getByTestId("inbox-assistant-item-detail-actions-item-1-approve").click();
      await expect(page.getByTestId("inbox-assistant-item-item-1")).toHaveCount(0);
      expect(seen).toEqual([{rev:1},{rev:1}]);
    });
  });
}

for (const width of [390, 1440]) {
  test(`daily wake notices can be dismissed at ${width}px`, async ({ page }, testInfo) => {
    const doc = JSON.parse(leadwrightStateJson({ planner: { name: "Content planner", stage: "watches" } }));
    const today = new Date();
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    const daily = (at: Date) => {
      const day = `${at.getFullYear()}-${String(at.getMonth()+1).padStart(2,"0")}-${String(at.getDate()).padStart(2,"0")}`;
      return { rev: 1, kind: "brake", assistant: "planner", at: at.toISOString(), state: "open", reason: `planner reached 100 wakes today (${day}); automatic starts pause until local midnight; eligible work stays pending` };
    };
    doc.items = { active: { ...daily(today), ref: `wake-day:${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`, notice: true }, expired: daily(yesterday) };
    mkdirSync(LEADS_ROOT, { recursive: true });
    const file = path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE);
    writeFileSync(file, JSON.stringify(doc));
    try {
      await page.setViewportSize({ width, height: 860 });
      await page.route("**/api/org/items/active/approve", async route => {
        expect(route.request().postDataJSON()).toEqual({ rev: 1 });
        doc.items.active.state = "approved";
        writeFileSync(file, JSON.stringify(doc));
        await route.fulfill({ json: { id: "active", kind: "brake", state: "approved", result: null, outputStatus: null } });
      });
      await page.goto("/inbox");
      await expect(page.getByTestId("inbox-assistant-item-active")).toBeVisible();
      await expect(page.getByTestId("inbox-assistant-item-expired")).toHaveCount(0);
      await expect(page.getByText("Eligible work resumes after midnight on the host.", {exact:false})).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("daily-wake-notice.png") });
      if (width < 600) {
        await page.getByTestId("inbox-row-active-more").click();
        await page.screenshot({ path: testInfo.outputPath("daily-wake-dismiss.png"), animations: "disabled" });
        await page.getByTestId("inbox-row-active-menu-dismiss").click();
      } else {
        await page.getByTestId("inbox-assistant-item-active").hover();
        await page.screenshot({ path: testInfo.outputPath("daily-wake-dismiss.png"), animations: "disabled" });
        await page.getByRole("button", {name:"Dismiss",exact:true}).click();
      }
      await expect(page.getByTestId("inbox-assistant-item-active")).toHaveCount(0);
    } finally { removeLeadsPath(LEADS_ROOT); }
  });
}
