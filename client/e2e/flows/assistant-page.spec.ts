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
    const history=page.getByTestId("assistant-open-activity");
    const contrast=await history.evaluate(el=>{
      const colors=[getComputedStyle(el).color,getComputedStyle(el.closest("footer")!).backgroundColor];
      const luminance=(color:string)=>{
        const rgb=color.match(/\d+/g)!.slice(0,3).map(value=>Number(value)/255).map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4);
        return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];
      };
      const [a,b]=colors.map(luminance);
      return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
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
      const sampleRules=
[
  "Keep keyboard focus visible on icon buttons when a menu is open.",
  "Name icon-only navigation controls according to their action.",
  "Keep destructive actions distinct from the primary action.",
  "Move focus to the new dialog heading when it opens.",
  "Return focus to the invoking control when a dialog closes.",
  "Support Escape to dismiss a plain menu without changing selection.",
  "Keep the keyboard focus ring outside rounded input borders.",
  "Preserve natural tab order on forms and toolbars.",
  "Let users move through menus with arrow keys.",
  "Avoid keyboard traps when the mobile overview is expanded.",
  "Make the active menu choice apparent to screen reader users.",
  "Do not rely on pointer hover to expose required actions.",
  "Keep the send action reachable with a hardware keyboard.",
  "Show selected text clearly without losing the surrounding context.",
  "Do not move focus unexpectedly when background work completes.",
  "Keep navigation labels readable on phone-sized screens.",
  "Allow long assistant names to wrap at word boundaries.",
  "Use sentence case for readable section headings.",
  "Keep menu labels distinct from their selected values.",
  "Label dates and times consistently in the chosen locale.",
  "Use plain language for access and connection failures.",
  "Show the current owner and status together on work items.",
  "Keep unavailable choices visible with a meaningful reason.",
  "Use an accessible name for each standalone icon button.",
  "Keep error descriptions close to their affected input.",
  "Use sufficient contrast for secondary metadata on light surfaces.",
  "Keep the primary action visible with the mobile keyboard open.",
  "Ensure recorded audio can be discarded before sending.",
  "Show pending review counts without clipped digits.",
  "Keep the original wording available when a recommendation changes it.",
  "Preserve the complete task brief when its board card is shortened."
];
      const ruleAt=(index:number)=>sampleRules[index];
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
      const {chosen:_chosen,...review}=stored.review;
      let saved={revision:0,session:null as null|{conversationId:string;references:typeof stored.references;review:typeof review},stale:false,omitted:0,conversationStarted:false};
      await page.context().route("**/api/org/assistant-chats/review",async route=>{
        const request=route.request().postDataJSON();
        if(request.action==="reviewSave"){
          expect(request.revision).toBe(saved.revision);
          expect(request.session.review).not.toHaveProperty("chosen");
          saved={...saved,revision:saved.revision+1,session:request.session,conversationStarted:true};
        }
        await route.fulfill({json:saved});
      });
      await page.goto("/org/assistants/planner?tab=learning");
      await page.evaluate(value=>sessionStorage.setItem("assistant-learning-review:planner",JSON.stringify(value)),stored);
      await page.reload();
      await page.getByRole("button",{name:"Save review for all devices"}).click();
      await expect(page.getByRole("button",{name:"Save review for all devices"})).toHaveCount(0);
      await expect(page.getByRole("region",{name:"Proposals by topic"})).toBeVisible();
      await expect(page.getByTestId("org-decisions-proposed-list").locator(":scope > li:visible")).toHaveCount(0);
      await page.getByRole("button",{name:"Resume learning review"}).click();
      const summary=page.getByTestId("learning-review-summary");
      await expect(summary.getByRole("checkbox")).toHaveCount(0);
      await expect(summary.getByRole("heading",{name:/Keyboard access/})).toBeVisible();
      await expect(summary.getByRole("heading",{name:/Readable labels/})).toHaveCount(1);
      await expect(summary.getByRole("heading",{name:/Other proposals/})).toHaveCount(1);
      await summary.locator("summary").filter({hasText:"Keyboard access"}).focus();
      await page.mouse.move(0,0);
      await page.screenshot({path:info.outputPath(`grouped-review-${width}.png`),animations:"disabled"});
      await summary.locator("summary").filter({hasText:"Keyboard access"}).click();
      await summary.getByText("Dismiss or discuss later · 2",{exact:true}).click();
      await summary.locator("summary").filter({hasText:"Readable labels"}).click();
      await summary.locator("summary").filter({hasText:"Other proposals"}).click();
      await expect(summary.getByRole("checkbox")).toHaveCount(31);
      await expect(summary.getByLabel("Edited wording")).toHaveValue("Name every icon-only control according to its action.");
      await expect(summary.getByText(ruleAt(1),{exact:true})).not.toBeVisible();
      await summary.getByText("Original learning",{exact:true}).click();
      await expect(summary.getByText(ruleAt(1),{exact:true})).toBeVisible();
      await summary.getByText("Original learning",{exact:true}).click();
      await page.mouse.move(0,0);
      await page.screenshot({path:info.outputPath(`grouped-details-${width}.png`),animations:"disabled"});
      const last=summary.getByRole("checkbox",{name:`Apply recommendation for ${ruleAt(30)}`});
      await last.check();
      await expect(last).toBeChecked();
      await expect(summary.getByRole("button",{name:"Confirm selected (1)"})).toBeEnabled();
      await page.reload();
      await summary.locator("summary").filter({hasText:"Other proposals"}).click();
      await expect(last).toBeChecked();
      await expect(summary.getByRole("button",{name:"Confirm selected (1)"})).toBeEnabled();
      await expect(summary.getByRole("button",{name:"Apply selected decisions"})).toHaveCount(0);
      // A second tab has no sessionStorage; one proposal has meanwhile been decided.
      saved={...saved,session:{...stored,references:stored.references.slice(1),review:{...review,recommendations:recommendations.slice(1)}},stale:true,omitted:1};
      const second=await page.context().newPage();
      await second.setViewportSize({width,height:width===390?844:width===820?1180:900});
      await second.route("**/api/org/decisions/pending-learnings",route=>route.fulfill({json:{blocks:blocks.slice(1),ambiguous:0,decisionBlocks:[]}}));
      await second.goto("/org/assistants/planner?tab=learning");
      await second.getByRole("button",{name:"Resume learning review"}).click();
      const restored=second.getByTestId("learning-review-summary");
      await expect(restored.getByText(/1 proposal changed/)).toBeVisible();
      await expect(restored.getByRole("button",{name:"Confirm selected (0)"})).toBeDisabled();
      await expect(restored.getByRole("heading",{name:/Keyboard access/})).toBeVisible();
      await second.screenshot({path:info.outputPath(`grouped-restored-${width}.png`),animations:"disabled"});
      await second.close();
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
