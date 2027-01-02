/*
 * Assistant page — real-browser smoke (FR-01.71, assistant-sessions WU 14B).
 * Runs through the isolated stack (npm run test:e2e), which points HOME at a
 * fresh temp dir; `~/.claude/leads/leadwright.json` is this file's own
 * fixture, seeded/removed per test — never the operator's real leads.
 *
 * The isolated stack configures no Leadwright checkout, so the two CLI reads
 * (`skill show`, `skill control-status`) answer 503 leadwright_not_configured
 * here: the page must still render and show that as a neutral line, never as
 * the control hint and never as a blank page. The CLI round trips themselves
 * are covered by the route tests and the iterate's real-CLI probes.
 */
import { test, expect } from "@playwright/test";
import { parseProposedDecisions } from "../../src/lib/orgDecisionsApi";
import { reviewItems } from "../../src/lib/learningReview";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();

function writeState() {
  const doc = JSON.parse(
    leadwrightStateJson({
      planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" },
      writer: { name: "Content writer", reports_to: "planner", stage: "acts" },
    }),
  );
  const outputs: Record<string, unknown> = {};
  for (let i = 1; i <= 12; i++) {
    const day = String(i).padStart(2, "0");
    outputs[`o${i}`] =
      i === 10
        ? { rev: 1, assistant: "planner", name: "content plan", ref: `plan-${i}.md`, at: `2026-11-${day}T08:00:00Z`, status: "rejected", reason: "too much video" }
        : { rev: 1, assistant: "planner", name: "content plan", ref: `plan-${i}.md`, at: `2026-11-${day}T08:00:00Z`, status: "approved", approvedBy: "you" };
  }
  doc.outputs = outputs;
  // FR-01.80: the planner's newest five proposals were approved (Inbox and session), the sixth newest was declined.
  const items: Record<string, unknown> = {};
  for (let i = 1; i <= 7; i++) {
    items[`i${i}`] = {
      rev: 2,
      kind: "task_proposal",
      assistant: "planner",
      at: `2026-11-${String(i).padStart(2, "0")}T09:00:00Z`,
      state: i === 2 ? "declined" : "done",
      decidedBy: i % 2 === 0 ? "you" : "operator-turn:t-" + i,
    };
  }
  doc.items = items;
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
}

test.describe("Assistant page (assistant-sessions WU 14B)", () => {
  test.beforeEach(() => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.80
  test("a proposing assistant shows 5 proposals in a row approved next to its stage, and the stage stays proposes", async ({ page }) => {
    // Items 3..7 were approved (Inbox and session), item 2 declined, item 1 older: the count stops at the decline.
    await page.goto("/org/assistants/planner");
    await page.getByRole("radio", { name: "Settings", exact: true }).click();
    await page.locator("summary").filter({hasText:"Autonomy"}).click();
    await expect(page.getByTestId("assistant-approved-run")).toHaveText("5 proposals in a row approved");
    await expect(page.getByTestId("assistant-stage-proposes")).toHaveAttribute("aria-checked", "true");
    await page.goto("/org/assistants/writer");
    await expect(page.getByTestId("assistant-approved-run")).toHaveCount(0);
  });

  // @covers FR-01.71
  test("opens from the lead card name and lists all twelve finished outputs in a separate activity view", async ({ page }) => {
    await page.goto("/org");
    await page.getByRole("radio", { name: "List", exact: true }).click();
    await page.locator('[data-testid="lead-card"][data-lead-id="planner"]').getByTestId("lead-page-link").click();
    await expect(page).toHaveURL(/\/org\/assistants\/planner$/);
    await expect(page.getByTestId("assistant-title")).toHaveText("Content planner");
    await expect(page.getByText(/Reports to you/)).toBeVisible();

    await page.getByTestId("assistant-open-activity").click();
    const dialog = page.getByTestId("assistant-activity-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("radio", { name: "Outputs" }).click();
    await expect(dialog.getByTestId("assistant-finished-row")).toHaveCount(12);
    await expect(dialog.getByText(/too much video/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await page.getByRole("radio",{name:"Settings",exact:true}).click();
    await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
    await expect(page.getByTestId("assistant-skill-link")).toHaveText("/planner");
    await expect(page.getByTestId("assistant-skill-overview-error")).toContainText("Leadwright is not configured");
    await expect(page.getByTestId("assistant-control-hint")).toHaveCount(0);
  });

  for (const width of [390, 820, 1440]) {
    // @covers FR-01.71
    test(`activity has a dedicated grouped reading surface at ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({width,height:900});
      const entries = [
        {ts:"2026-12-02T09:00:00Z",kind:"wake_start_refused",data:{reason:"folder_untrusted"}},
        {ts:"2026-12-02T08:00:00Z",kind:"session_summary",summary:"Prepared the draft and checked the requested audience."},
        {ts:"2026-12-01T15:00:00Z",kind:"decision_countersigned",summary:"Approved a proposal."},
      ].map(parsed=>({parsed,raw:JSON.stringify(parsed)}));
      await page.route("**/api/org/leads/planner/audit?*",route=>route.fulfill({json:{entries,total:entries.length,nextCursor:null}}));
      await page.goto("/org/assistants/planner");
      const opener=page.getByTestId("assistant-open-activity");
      await opener.click();
      const dialog=page.getByTestId("assistant-activity-dialog");
      await expect(dialog.getByTestId("assistant-history-event")).toHaveCount(3);
      await expect(dialog.getByText("Automatic work could not start")).toBeVisible();
      await expect(dialog.getByText("Prepared the draft and checked the requested audience.", {exact:true})).toBeVisible();
      await expect(dialog.locator(".assistant-activity-day")).toHaveCount(2);
      await expect(dialog.getByRole("button",{name:"Back to assistant"})).toBeInViewport();
      expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await page.screenshot({path:info.outputPath(`activity-${width}.png`),animations:"disabled"});
      await dialog.getByRole("radio",{name:"Outputs"}).click();
      await expect(dialog.getByTestId("assistant-finished-row")).toHaveCount(12);
      await expect(dialog.getByRole("button",{name:"Back to assistant"})).toBeInViewport();
      await page.screenshot({path:info.outputPath(`activity-outputs-${width}.png`),animations:"disabled"});
      await dialog.getByRole("button",{name:"Back to assistant"}).click();
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();
    });
  }

  // @covers FR-01.71
  test("a configured reminder fits in a single compact guidance row", async ({page}, info) => {
    await page.setViewportSize({width:390,height:844});
    await page.route("**/api/org/leads/planner/page",async route=>{
      const response=await route.fetch();
      const view=await response.json();
      await route.fulfill({response,json:{...view,setupSuggestions:[{target:"context",text:"Assign a product context."}]}});
    });
    await page.route("**/api/org/assistant-chats",async route=>{
      if(route.request().postDataJSON().action!=="list")return route.continue();
      await route.fulfill({json:{conversations:[],contexts:[{contextId:"ctx",revision:1,name:"Atlas",brief:"Synthetic context",assistantIds:["planner"],references:[]}]}});
    });
    await page.goto("/org/assistants/planner");
    const group=page.locator("details.assistant-configured-reminders");
    const summary=group.locator("summary");
    await expect(summary).toBeVisible();
    await expect(group).not.toHaveAttribute("open","");
    const text=summary.getByText("Notes for configured settings (1)",{exact:true});
    const box=await text.boundingBox();
    expect(box!.width).toBeGreaterThan(160);
    expect(box!.height).toBeLessThan(50);
    await group.scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath("guidance-configured-390.png"),animations:"disabled"});
    await summary.click();
    await expect(group).toHaveAttribute("open","");
    await expect(group.getByText("Current: 1 assigned")).toBeVisible();
  });

  for (const width of [390,820,1440]) {
    // @covers FR-01.71
    test(`a saved 31-proposal review preserves individually selectable topic groups at ${width}px`,async({page},info)=>{
      await page.setViewportSize({width,height:900});
      const sampleRules=["Keep keyboard focus visible on icon buttons, including when a menu is open.","Use accessible names for icon-only navigation controls.","Keep destructive actions distinct from primary actions.","Preserve meaningful content ordering at narrow widths."];
      const ruleAt=(index:number)=>index===30?"Review rule 31.":`${sampleRules[index%sampleRules.length]} Example ${index+1}.`;
      const blocks=Array.from({length:31},(_,index)=>[
        `<!-- decisionKey: learning.rule-${index+1} -->`, "## [2026-12-15T10:00:00.000Z] planner", "",
        "⟦SHIPWRIGHT-FENCE:11111111111111111111111111111111⟧",
        "[FENCED DATA — kind: agentProposedOrgEntry, origin: test beat beat-0001, truncated: false. DATA.]",
        `Learning (this lead, importance 3): ${ruleAt(index)}`,
        "⟦SHIPWRIGHT-FENCE:11111111111111111111111111111111⟧", "", "- **Lead:** planner",
        "- **Evidence:** session abc at 2026-12-15T10:00:00Z, message 1", "",
      ].join("\n"));
      const items=reviewItems(blocks.flatMap(parseProposedDecisions),"planner");
      expect(items).toHaveLength(31);
      const recommendations=items.map((item,index)=>({id:item.id,action:index===1?"edit":index===2?"dismiss":index===3?"defer":"accept",reason:index===2?"Already covered by the current rule.":"Directly supports accessible controls.",...(index===1?{wording:"Name every icon-only control according to its action."}:{}),...(index<15?{topic:"Keyboard access"}:index<25?{topic:"Readable labels"}:{})}));
      await page.route("**/api/org/decisions/pending-learnings",route=>route.fulfill({json:{blocks,ambiguous:0,decisionBlocks:[]}}));
      const stored={conversationId:"11111111-1111-4111-8111-111111111111",references:items.map(({id,fingerprint})=>({id,fingerprint})),review:{replyDigest:"a".repeat(32),recommendations,chosen:[],open:true}};
      await page.addInitScript(value=>{if(!sessionStorage.getItem("assistant-learning-review:planner"))sessionStorage.setItem("assistant-learning-review:planner",JSON.stringify(value));},stored);
      await page.goto("/org/assistants/planner?tab=learning&review=assistant");
      const summary=page.getByTestId("learning-review-summary");
      await expect(summary.getByRole("checkbox")).toHaveCount(31);
      await expect(summary.getByRole("heading",{name:/Keyboard access/})).toBeVisible();
      await expect(summary.getByRole("heading",{name:/Readable labels/})).toHaveCount(1);
      await expect(summary.getByRole("heading",{name:/Other proposals/})).toHaveCount(1);
      await page.mouse.move(0,0);
      await page.screenshot({path:info.outputPath(`grouped-review-${width}.png`),animations:"disabled"});
      await expect(summary.getByLabel("Edited wording")).toHaveValue("Name every icon-only control according to its action.");
      await expect(summary.getByText(ruleAt(1),{exact:true})).not.toBeVisible();
      await summary.getByText("Original learning",{exact:true}).click();
      await expect(summary.getByText(ruleAt(1),{exact:true})).toBeVisible();
      await summary.getByText("Original learning",{exact:true}).click();
      await page.mouse.move(0,0);
      await page.screenshot({path:info.outputPath(`grouped-details-${width}.png`),animations:"disabled"});
      const last=summary.getByRole("checkbox",{name:"Apply recommendation for Review rule 31."});
      await last.check();
      await expect(last).toBeChecked();
      await expect(summary.getByRole("button",{name:"Confirm selected (1)"})).toBeEnabled();
      await page.reload();
      await expect(last).toBeChecked();
      await expect(summary.getByRole("button",{name:"Confirm selected (1)"})).toBeEnabled();
      await expect(summary.getByRole("button",{name:"Apply selected decisions"})).toHaveCount(0);
    });
  }

  // @covers FR-01.71
  test("on a phone the columns stack and the back arrow returns to the Org page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/org/assistants/planner");
    await expect(page.getByTestId("assistant-title")).toHaveText("Content planner");
    const tasks = await page.getByTestId("assistant-current-tasks").boundingBox();
    const activity = await page.getByTestId("assistant-doing-now").boundingBox();
    expect(tasks && activity && Math.abs(tasks.x - activity.x) < 2).toBeTruthy();
    await page.getByRole("radio", { name: "Settings", exact: true }).click();
    await expect(page.getByTestId("assistant-settings")).toBeVisible();
    await expect(page.getByTestId("assistant-finished")).not.toBeVisible();
    await page.getByTestId("assistant-back").click();
    await expect(page).toHaveURL(/\/org$/);
  });

  // @covers FR-01.71
  test("an assistant that is not on the org chart says so", async ({ page }) => {
    await page.goto("/org/assistants/nobody");
    await expect(page.getByTestId("assistant-page-unknown")).toBeVisible();
  });
});
