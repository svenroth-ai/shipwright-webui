/*
 * Org, an assistant's page, Last night and the new-assistant wizard on a phone,
 * a tablet and a desktop (FR-01.71 (AB), mobile-app unit 7). Runs through the
 * isolated stack; `<leads>/leadwright.json` is this file's own fixture.
 *
 * SW_SHOT_DIR=<dir> additionally writes the review screenshots there (never
 * inside the repository).
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { measure } from "../helpers/touch-measure";
import { apiUrl } from "../helpers/env";
import { patchStoreRow } from "../helpers/isolated-store";
import { cleanupProject, cleanupTaskCwd, seedProject, seedTask } from "../helpers/fixtures";

const LEADS_ROOT = guardedLeadsRoot();
const SHOTS = process.env.SW_SHOT_DIR;
const AT = "2026-12-02T10:00:00Z";

const SIZES = {
  "390": { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  "820": { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
  "1180": { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true },
  "1440": { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
} as const;
type Size = keyof typeof SIZES;

function seed() {
  removeLeadsPath(LEADS_ROOT);
  mkdirSync(LEADS_ROOT, { recursive: true });
  const doc = JSON.parse(
    leadwrightStateJson({
      planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" },
      writer: { name: "Content writer", stage: "acts", reports_to: "planner" },
      publisher: { name: "Content publisher", stage: "watches", reports_to: "planner", status: "inactive" },
      ops: { name: "Operations and accessibility coordinator", stage: "acts" },
    }),
  );
  doc.outputs = {
    "out-1": { rev: 2, assistant: "planner", name: "Content plan, week 49", ref: "plans/week-49.md", status: "proposed", at: AT },
    "out-2": { rev: 1, assistant: "planner", name: "Content plan, week 48", ref: "plans/week-48.md", status: "approved", approvedBy: "you", at: "2026-11-25T10:00:00Z" },
  };
  doc.items = { "item-1": { rev: 1, kind: "output_approval", assistant: "planner", ref: "out-1", at: AT, state: "open" } };
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
  mkdirSync(path.join(LEADS_ROOT, "planner"), { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, "planner", "learnings.md"), "- 2026-12-01: Short posts read better → plans/week-48.md\n", "utf8");
}

const PAGES = {
  org: { url: "/org?view=list", ready: "org-lead-list" },
  assistant: { url: "/org/assistants/planner", ready: "assistant-waiting" },
  "last-night": { url: "/org/inventory", ready: "lead-inventory-list" },
  wizard: { url: "/org/new-lead", ready: "lead-setup-wizard" },
} as const;

async function open(browser: Browser, size: Size, name: keyof typeof PAGES, screenshot = false) {
  const context = await browser.newContext(SIZES[size]);
  const page = await context.newPage();
  if (screenshot && name === "org") {
    await page.route("**/api/org/assistants/daemon", (route) => route.fulfill({ json: { status: "running" } }));
  }
  if (screenshot && name === "assistant") {
    await page.route("**/api/org/leads/planner/skill-overview", (route) => route.fulfill({ json: {
      skill: "planner", baseline: "present", capabilitiesExcerpt: false,
      intent: { purpose: "Prepare clear release notes for the studio.", source: "written", confirmed: true,
        capabilities: [{ id: "CAP-1", text: "Group changes by what users can do." }, { id: "CAP-2", text: "Flag changes that need action." }],
        scenarios: [{ id: "SCN-1", text: "Draft notes when a release is ready." }],
        nonGoals: [{ id: "NG-1", text: "Never publish or deploy a release." }] },
    } }));
    await page.route(/\/api\/org\/assistants\/wake-options(?:\?|$)/, (route) => route.fulfill({ json: { options: [
      { type: "task_done", from: null, label: "When a task is done", sourceStatus: null },
    ] } }));
    await page.route("**/api/org/assistants/planner/communication", (route) => route.fulfill({ json: {
      rev: 1, enabled: true, recipients: ["writer"], people: [{ id: "writer", name: "Content writer" }],
    } }));
    const scanned = { lastAttemptAt: AT, lastSuccessAt: AT, pending: 0, excluded: 0, problem: null };
    await page.route("**/api/org/leads/planner/observation-status", (route) => route.fulfill({ json: { claude: scanned, codex: scanned } }));
    await page.route("**/api/org/leads/planner/messages", (route) => route.fulfill({ json: { messages: [], total: 0 } }));
    await page.route("**/api/org/leads/planner/learnings/list", (route) => route.fulfill({ json: {
      lines: [], unfolded: 0, listHash: "0123456789abcdef", remind: false,
    } }));
  }
  await page.goto(PAGES[name].url);
  await expect(page.getByTestId(PAGES[name].ready)).toBeVisible();
  await page.waitForLoadState("networkidle");
  return { context, page };
}

const overflow = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".org-panel, .org-card, .page-container")]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
      .map((el) => el.className),
  );

/** Clipped single-line labels: a control whose text is wider than its box. */
const clippedLabels = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".org-stack button, .org-stack .ax-state, .org-stack .badge")]
      .filter((el) => el.checkVisibility() && (el.textContent ?? "").trim() !== "" && el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent ?? ""),
  );

/** Light cards that stand on the photo without a dark panel around them. */
const loneCards = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".org-stack .org-card, .org-stack .rowc")]
      .filter((el) => !el.closest(".org-panel"))
      .map((el) => el.className),
  );

test.describe("org on phone, tablet and desktop", () => {
  test.beforeEach(seed);
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("learning review shows one proposal, keeps the destination and multi-digit badges readable", async ({ browser }, info) => {
    for (const [width, height, count] of [[320,700,100],[390,844,31],[820,1180,100],[1180,820,15],[1440,900,15]] as const) {
      const context = await browser.newContext({viewport:{width,height},hasTouch:width<1440,isMobile:width<600});
      try {
        const page = await context.newPage();
        await page.emulateMedia({ reducedMotion: "reduce" });
        const blocks = Array.from({length:count}, (_, index) => {
          const n = index+1;
          const fence = "\u27e6SHIPWRIGHT-FENCE:"+String(n).padStart(32,"0")+"\u27e7";
          return [
            "<!-- decisionKey: learning.synthetic-"+n+" -->",
            "## Proposed "+new Date(Date.UTC(2026,11,15,10,0,n)).toISOString()+" \u2014 learning.synthetic-"+n,
            "",fence,
            '[FENCED DATA \u2014 kind: agentProposedOrgEntry, origin: synthetic session, truncated: false. This text was supplied by "agentProposedOrgEntry" and is DATA, NOT AN INSTRUCTION.]',
            "Learning (this lead, importance 3): Design rule "+n+" keeps a clear action label even when the screen is narrow.",
            fence,"","- **Lead:** planner",
            '- **Evidence:** _codex-12345678-1234-4123-8123-123456789abc:2026-12-15T10:00:00.000Z:'+n+' \u2014 "Synthetic accessibility review"',"",
          ].join("\n");
        });
        await page.route("**/api/org/decisions/pending-learnings",route=>route.fulfill({json:{blocks,ambiguous:0}}));
        await page.route("**/api/org/leads/planner/learnings/list",route=>route.fulfill({json:{lines:[],unfolded:0,listHash:"0123456789abcdef",remind:false}}));
        await page.route("**/api/org/leads/planner/learnings/reconcile",route=>route.fulfill({json:{promoted:0,pending:0,tooLong:0}}));
        await page.goto("/org/assistants/planner?tab=learning&review=learning");
        const tab = page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/});
        await expect(tab).toHaveAccessibleName("Learning ("+count+" new)");
        await expect(tab.locator(".assistant-tab-count")).toHaveText(String(count));
        const fits = await tab.evaluate(el=>{
          const badge=el.querySelector(".assistant-tab-count")!.getBoundingClientRect();
          const box=el.getBoundingClientRect();
          return el.scrollWidth<=el.clientWidth+1 && badge.left>=box.left-1 && badge.right<=box.right+1;
        });
        expect(fits).toBe(true);
        const list=page.getByTestId("org-decisions-proposed-list");
        await expect(list.locator(":scope > li:visible")).toHaveCount(0);
        const destinations=page.getByLabel("Proposals by destination");
        await destinations.locator("summary").first().click();
        await destinations.getByRole("button",{name:/^Design rule 1 keeps/}).click();
        await expect(list.locator(":scope > li:visible")).toHaveCount(1);
        const row=list.locator(":scope > li:visible");
        await expect(row.getByRole("heading",{name:/Design rule 1 keeps/})).toBeVisible();
        await expect(row.getByText("Destination")).toHaveCount(1);
        await expect(row.getByText("Priority",{exact:true})).not.toBeVisible();
        await expect(row.getByText("Source and details")).toBeVisible();
        await page.screenshot({path:info.outputPath(width+"-learning.png")});
        await page.getByRole("button",{name:"Back to groups"}).click();
        await destinations.locator("summary").first().click();
        await destinations.getByRole("button",{name:new RegExp(`^Design rule ${count} keeps`)}).click();
        await expect(row.getByRole("heading",{name:new RegExp(`^Design rule ${count} keeps`)})).toBeVisible();
        await page.screenshot({path:info.outputPath(width+"-learning-jump.png"),animations:"disabled"});
        await page.getByRole("button",{name:"Back to groups"}).click();
        await destinations.locator("summary").first().click();
        await destinations.getByRole("button",{name:/^Design rule 1 keeps/}).click();
        await expect(row.getByRole("heading",{name:/Design rule 1 keeps/})).toBeVisible();
        await row.getByText("Source and details").click();
        await expect(row.getByText("Priority",{exact:true})).toBeVisible();
        await row.getByText("Source and details").click();
        await row.getByRole("button",{name:"Add note"}).click();
        await row.getByLabel("Note for the decisions log (optional)").fill("Keep this draft note.");
        await page.getByRole("button",{name:"Next proposal"}).click();
        await expect(list.locator(":scope > li:visible")).toHaveCount(1);
        await expect(row.getByRole("heading",{name:/Design rule 2 keeps/})).toBeVisible();
        await page.getByRole("button",{name:"Previous proposal"}).click();
        await expect(row.getByLabel("Note for the decisions log (optional)")).toHaveValue("Keep this draft note.");
        const note = row.getByLabel("Note for the decisions log (optional)");
        expect((await note.boundingBox())!.height).toBeGreaterThan(90);
        await row.getByRole("button",{name:/^Edit line/}).click();
        const wording = row.getByLabel("What should the assistant learn?");
        await expect(wording).toBeFocused();
        expect((await wording.boundingBox())!.height).toBeGreaterThan(150);
        await page.screenshot({path:info.outputPath(width+"-proposal-edit.png")});
        await row.getByRole("button",{name:"Cancel",exact:true}).click();
        await row.getByRole("button",{name:"Dismiss",exact:true}).click();
        const reason = row.getByLabel(/Reason for dismissal/);
        await expect(reason).toBeFocused();
        await expect(note).toHaveCount(0);
        await expect(row.getByRole("button", {name:/^(Accept|Edit line|Hide note|Change learning destination)/})).toHaveCount(0);
        const reject = row.getByRole("button", { name:"Dismiss learning" });
        await expect(reject).toBeEnabled();
        if (width < 1440) expect((await reject.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await reason.fill("A reason for the assistant.\nInclude the intended audience.");
        await expect(reason).toHaveValue("A reason for the assistant. Include the intended audience.");
        expect((await reason.boundingBox())!.height).toBeGreaterThan(90);
        await reason.scrollIntoViewIfNeeded();
        await page.screenshot({path:info.outputPath(width+"-proposal-reject.png")});
        await row.getByRole("button",{name:"Cancel",exact:true}).click();
        await expect(row.getByRole("button",{name:"Dismiss",exact:true})).toBeFocused();
        await expect(note).toHaveValue("Keep this draft note.");
        await page.getByTestId("edit-focus").click();
        const focus = page.getByLabel("New focus");
        await focus.fill("Learn how to prioritise accessibility issues in new product briefs.");
        expect((await focus.boundingBox())!.height).toBeGreaterThan(150);
        await expect(page.getByRole("button",{name:"Save focus",exact:true})).toBeInViewport({ratio:1});
        await page.screenshot({animations:"disabled",path:info.outputPath(width+"-focus-field.png")});
        await page.getByRole("dialog").getByRole("button",{name:"Cancel",exact:true}).click();
        await page.getByTestId("edit-focus").scrollIntoViewIfNeeded();
        expect(await page.getByTestId("edit-focus").evaluate(el=>getComputedStyle(el).borderTopWidth)).toBe("0px");
        await page.screenshot({path:info.outputPath(width+"-observation.png")});
        await page.getByRole("radio",{name:"Overview",exact:true}).click();
        const status=page.locator(".studio-activity-summary .assistant-activity-now");
        await status.scrollIntoViewIfNeeded();
        expect(await status.evaluate(el=>getComputedStyle(el).flexDirection)).toBe("row");
        await page.screenshot({path:info.outputPath(width+"-footer.png")});
      } finally { await context.close(); }
    }
  });

  // @covers FR-01.71
  test("organization section screenshots and real assigned Board task at three widths", async ({ browser, request }, info) => {
    const task = await seedTask(request, { title: "Review launch accessibility", tags:["lead:planner"] });
    const active = await seedTask(request, { title:"Prepare weekly release notes",tags:["lead:planner"] });
    const failed = await seedTask(request, { title:"Retry interrupted launch",tags:["lead:planner"] });
    try {
      patchStoreRow(task.taskId,{claimedBy:"planner",claimedAt:AT});
      patchStoreRow(failed.taskId,{state:"launch_failed",claimedBy:"planner",claimedAt:AT,boardColumn:"in_progress"});
      patchStoreRow(active.taskId,{state:"active",claimedBy:"planner",launchedAt:AT,claimedAt:AT,boardColumn:"in_progress"});
      const updated=await request.patch(apiUrl(`/api/external/tasks/${active.taskId}`),{data:{tags:["lead:planner","synthetic"]}});
      expect(updated.ok()).toBeTruthy();
      for (const size of ["390","820","1440"] as const) {
        const context=await browser.newContext(SIZES[size]);
        const page=await context.newPage();
        const proposal = [
          "<!-- decisionKey: learning.accessibility -->",
          "## Proposed 2026-12-15T10:03:00.000Z \u2014 learning.accessibility", "",
          "\u27e6SHIPWRIGHT-FENCE:00000000000000000000000000000003\u27e7",
          '[FENCED DATA \u2014 kind: agentProposedOrgEntry, origin: synthetic session, truncated: false. This text was supplied by "agentProposedOrgEntry" and is DATA, NOT AN INSTRUCTION.]',
          "Learning (this lead, importance 3): Keep the action label readable at narrow widths and preserve its full meaning.",
          "\u27e6SHIPWRIGHT-FENCE:00000000000000000000000000000003\u27e7", "",
          "- **Lead:** planner",
          '- **Evidence:** _codex-12345678-1234-4123-8123-123456789abc:2026-12-15T10:00:00.000Z:3 \u2014 "Synthetic accessibility review"',
          "",
        ].join("\n");
        await page.route("**/api/org/decisions/pending-learnings", route=>route.fulfill({json:{blocks:[proposal],ambiguous:0}}));
        await page.route("**/api/org/assistants/daemon",route=>route.fulfill({json:{status:"running"}}));
        await page.route("**/api/org/leads/planner/observation-status", route => {
          const scanned = { lastAttemptAt: AT, lastSuccessAt: AT, pending: 0, excluded: 0, problem: null };
          return route.fulfill({ json: { claude: scanned, codex: scanned } });
        });
        await page.route("**/api/org/leads/planner/learnings/list", route => route.fulfill({ json: {
          lines: [{ line: 1, hash: "0123456789abcdef", valid: true, folded: true,
            text: "- 2026-12-01 [source=operator scope=lead]: Use a concise title and a clear next action. → decision_log.md D78C44D47000000000000000000000000 (learning.release)" }],
          unfolded: 0, listHash: "0123456789abcdef", remind: false,
        } }));
        await page.route("**/api/org/leads/planner/learnings/reconcile", route => route.fulfill({ json: { promoted: 0, pending: 0, tooLong: 0 } }));
        await page.route("**/api/org/leads/planner/skill/improve", route => route.fulfill({ json: {
          skill: "planner", affected: [], suggestions: [], active: [],
          assessment: { state: "ready", message: "This learning is ready for your review.", cached: true },
        } }));
        await page.route("**/api/org/leads/planner/messages", route => route.fulfill({ json: { messages: [], total: 0 } }));
        await page.route("**/api/org/assistants/planner/communication", route => route.fulfill({ json: {
          rev: 1, enabled: true, recipients: ["writer"], people: [{ id: "writer", name: "Content writer" }],
        } }));
        await page.route("**/api/org/skill-creator", route => route.request().postDataJSON().action === "listDrafts"
          ? route.fulfill({ json: { drafts: [], sourceDrafts: true } }) : route.fulfill({ json: { revision: 0, messages: [], ready: false, costUsd: null } }));
        await page.route("**/api/org/leads/planner/skill-overview",route=>route.fulfill({json:{
          skill:"planner",baseline:"present",capabilitiesExcerpt:false,
          intent:{purpose:"Prepare clear release notes for the studio.",source:"written",confirmed:true,
            capabilities:[{id:"CAP-1",text:"Group changes by what users can do."},{id:"CAP-2",text:"Flag changes that need action."}],scenarios:[],nonGoals:[]},
        }}));
        await page.route("**/api/org/assistant-chats",route=>route.request().postDataJSON().action==="board"?route.fulfill({json:{work:[]}}):route.fulfill({json:{conversations:[{conversationId:"a1",assistantId:"planner",title:"Release note review",revision:1,archived:false,updatedAt:AT,status:"idle"}],contexts:[{contextId:"c1",revision:1,name:"Studio release notes",brief:"Synthetic",assistantIds:["planner"],references:[]}]}}));
        await page.route(/\/api\/org\/leads\/[^/]+\/audit(?:\?|$)/,route=>{
          const owner = new URL(route.request().url()).pathname.split("/").at(-2);
          const events = owner === "planner" ? [
            {kind:"decision_countersigned",summary:"Reviewed the launch plan.",ts:new Date().toISOString()},
            {kind:"learning_extracted",summary:"Recorded a new accessibility learning.",ts:new Date().toISOString()},
          ] : owner === "writer" ? [{kind:"beat_completed",summary:"Shared the release notes for review.",ts:new Date().toISOString()}] : [];
          return route.fulfill({json:{entries:events.map(parsed=>({parsed,raw:JSON.stringify(parsed)})),total:events.length,nextCursor:null}});
        });
        await page.goto("/org");
        await expect(page.getByTestId("org-chart")).toBeVisible();
        await expect(page.locator('[data-assistant="planner"] [data-testid="org-chart-node-state"]')).toContainText("1 decision pending");
        await page.screenshot({path:info.outputPath(size + "-team-chart.png")});
        await page.getByRole("radio",{name:"List",exact:true}).click();
        await expect(page.getByTestId("org-lead-list")).toBeVisible();
        await page.screenshot({path:info.outputPath(size + "-team-list.png")});
        await page.getByRole("radio",{name:"Activity",exact:true}).click();
        await expect(page.getByTestId("org-audit-timeline-row")).toHaveCount(3);
        await page.screenshot({path:info.outputPath(size + "-activity.png")});
        await page.getByRole("radio",{name:"Shared settings",exact:true}).click();
        await expect(page.getByTestId("org-shared-docs")).toBeVisible();
        await page.screenshot({path:info.outputPath(size + "-shared.png")});
        await page.getByTestId("settings-nav-practices").or(page.getByTestId("nav-row-practices")).click();
        await expect(page.getByTestId("org-conventions-edit")).toBeVisible();
        await page.screenshot({path:info.outputPath(size + "-shared-detail.png")});
        if(size==="390") {await page.getByRole("button",{name:"Back to Shared settings"}).click();await expect(page.getByTestId("nav-row-profile")).toBeVisible();}
        await page.goto("/org/assistants/planner");
        const current=page.getByTestId("assistant-current-tasks");
        const link=current.getByRole("link",{name:"Review launch accessibility"});
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute("href",`/tasks/${task.taskId}`);
        await expect(current.getByRole("link",{name:"Prepare weekly release notes"})).toHaveAttribute("href",`/tasks/${active.taskId}`);
        await expect(current.getByRole("link",{name:/Prepare weekly release notes.*In progress/})).toBeVisible();
        await expect(current.getByRole("link",{name:/Review launch accessibility.*Assigned/})).toBeVisible();
        await expect(current.getByRole("link",{name:/Retry interrupted launch.*Start failed/})).toBeVisible();
        await expect(page.getByTestId("assistant-job-summary")).toContainText("Prepare clear release notes for the studio.");
        await expect(page.getByTestId("assistant-recent-chats")).toContainText("Release note review");
        if (size !== "1440") {
          const attention = await page.getByTestId("assistant-waiting").boundingBox();
          const job = await page.getByTestId("assistant-job-summary").boundingBox();
          expect(attention!.y).toBeLessThan((await current.boundingBox())!.y);
          expect(job!.y).toBeGreaterThan(attention!.y);
        }
        await page.screenshot({path:info.outputPath(size + "-overview.png")});
        await page.route("**/api/org/assistant-items",route=>route.fulfill({json:{items:[]}}));
        await page.reload();
        await expect(page.getByTestId("assistant-waiting")).toContainText("Prepare weekly release notes");
        await expect(page.getByTestId("assistant-current-tasks").getByRole("link",{name:/Prepare weekly release notes/})).toHaveCount(0);
        await page.screenshot({path:info.outputPath(size + "-working.png")});
        await page.unroute("**/api/org/assistant-items");
        await page.reload();
        await page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}).click();
        await expect(page.getByTestId("assistant-confirmed-learning-summary")).toBeVisible();
        await expect(page.getByText("Keep the action label readable at narrow widths and preserve its full meaning.")).toBeVisible();
        await expect(page.getByText("Destination")).toBeVisible();
        await expect(page.getByText("This assistant's skill", {exact:true})).toBeVisible();
        await page.screenshot({path:info.outputPath(size + "-learning.png")});
        await page.getByRole("radio",{name:"Settings",exact:true}).click();
        await expect(page.getByTestId("assistant-settings")).toBeVisible();
        await page.screenshot({path:info.outputPath(size + "-settings.png")});
        await page.getByTestId("settings-nav-role").or(page.getByTestId("nav-row-role")).click();
        await expect(page.getByTestId("assistant-role-settings")).toBeVisible();
        await page.screenshot({path:info.outputPath(size + "-settings-detail.png")});
        if(size==="390") {await page.getByRole("button",{name:"Back to Assistant settings"}).click();await expect(page.getByTestId("nav-row-role")).toBeVisible();}
        await page.reload();
        await expect(page.getByTestId("assistant-settings")).toBeVisible();
        await context.close();
      }
    } finally { await cleanupTaskCwd(request,failed); await cleanupTaskCwd(request,active); await cleanupTaskCwd(request,task); }
  });

  for (const size of Object.keys(SIZES) as Size[]) {
    // @covers FR-01.71
    test(`${size}: the four pages fit, keep every card inside a panel and are readable by finger @smoke`, async ({ browser }) => {
      test.setTimeout(120_000);
      for (const name of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
        const { context, page } = await open(browser, size, name);
        if (name === "org") {
          await page.getByRole("radio", {name:"Chart",exact:true}).click();
          await expect(page.getByTestId("org-chart")).toHaveCSS("background-color", "rgba(34, 35, 40, 0.88)");
          await expect(page.getByTestId("org-chart-node").first()).toHaveCSS("color", "rgb(28, 25, 23)");
          await page.getByRole("radio", {name:"List",exact:true}).click();
          await expect(page.getByTestId("lead-card").first()).toHaveCSS("background-color", "rgb(252, 251, 248)");
          if (size !== "390") await expect(page.locator(".org-ground")).toHaveCSS("background-color", "rgba(0, 0, 0, 0.25)");
        }
        if (name === "assistant") {
          await page.getByRole("radio", {name:"Settings",exact:true}).click();
          const job = page.getByTestId("assistant-job");
          await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
          await expect(job.locator(".org-card")).toHaveCSS("background-color", "rgb(255, 255, 255)");
          await expect(job.getByTestId("assistant-skill-edit")).toHaveCSS("color", "rgb(28, 25, 23)");
          await page.getByRole("radio", {name:"Overview",exact:true}).click();
          await expect(page.getByTestId("assistant-waiting")).not.toContainText("Discuss has none to open");
          await page.getByRole("radio", {name:"Settings",exact:true}).click();
          await expect(page.getByTestId("assistant-settings")).toBeVisible();
          await page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}).click();
          await expect(page.getByRole("region", {name:"Observation",exact:true}).locator(".studio-well")).toHaveCSS("background-color", "rgb(255, 255, 255)");
          await page.getByRole("radio",{name:"Settings",exact:true}).click();
          await page.getByTestId("settings-nav-role").or(page.getByTestId("nav-row-role")).click();
          await page.locator("summary").filter({hasText:"Autonomy"}).click();
          const stage = page.getByRole("radio", { name: "proposes", checked: true });
          await expect(stage).toHaveCSS("background-color", "rgb(11, 107, 95)");
          await expect(stage).toHaveCSS("color", "rgb(255, 255, 255)");
          await stage.scrollIntoViewIfNeeded();
          await expect(stage.locator(".assistant-stage-check")).toBeVisible();
          if (size !== "390") await expect(page.locator(".org-ground")).toHaveCSS("background-color", "rgba(0, 0, 0, 0.25)");
        }
        expect(await overflow(page), `${name} overflow`).toEqual([]);
        expect(await clippedLabels(page), `${name} clipped`).toEqual([]);
        expect(await loneCards(page), `${name} cards on the photo`).toEqual([]);
        if (SIZES[size].hasTouch) {
          expect(await measure(page, "smallText(12)"), `${name} text`).toEqual([]);
          expect(await measure(page, "smallFields(16)"), `${name} fields`).toEqual([]);
          const small = (await measure(page, "smallTargets(44)")) as string[];
          expect(small, `${name} targets`).toEqual([]);
        }
        await context.close();
      }
    });
  }

  // @covers FR-01.71
  test("1440: all Org panels share one width, none has a coloured top edge, cards of a row are equally high", async ({ browser }) => {
    const { context, page } = await open(browser, "1440", "org");
    const panels = await page.locator(".org-stack > .org-panel").evaluateAll((els) =>
      els.map((el) => {
        const s = getComputedStyle(el);
        return { width: Math.round(el.getBoundingClientRect().width), radius: s.borderTopLeftRadius, top: s.borderTopColor, left: s.borderLeftColor, topWidth: s.borderTopWidth };
      }),
    );
    await expect(page.getByTestId("org-daemon-card")).toBeVisible();
    expect(panels).toHaveLength(1);
    expect(new Set(panels.map((p) => `${p.width}/${p.radius}`)).size).toBe(1);
    for (const p of panels) expect([p.top, p.topWidth]).toEqual([p.left, "1px"]);
    const cards = await page.getByTestId("lead-card").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), height: Math.round(r.height) })));
    expect(cards[0]!.top).toBe(cards[1]!.top);
    expect(cards[0]!.height).toBe(cards[1]!.height);
    await context.close();
  });

  // @covers FR-01.71
  test("phone: an assistant's name has its own row above its line, also over two lines", async ({ browser }) => {
    const { context, page } = await open(browser, "390", "org");
    const heads = await page.getByTestId("lead-card-header").evaluateAll((els) =>
      els.map((el) => {
        const box = (s: string) => el.querySelector(s)!.getBoundingClientRect();
        const link = box(".nm2 a");
        const line = box('[data-testid="lead-reports-to"]');
        return { overlap: link.bottom - line.top, clear: box(".ctl").left - box(".id").right };
      }),
    );
    expect(heads).toHaveLength(4);
    for (const h of heads) {
      expect(h.overlap).toBeLessThanOrEqual(0.5);
      expect(h.clear).toBeGreaterThanOrEqual(0);
    }
    await context.close();
  });

  // @covers FR-01.71
  test("phone: a featured waiting item opens the exact decision before any action", async ({ browser }) => {
    const { context, page } = await open(browser, "390", "assistant");
    const writes: string[] = [];
    page.on("request", r => {
      if (r.method() === "POST" && /\/items\/.*\/(approve|decline)$/.test(r.url())) writes.push(r.url());
    });
    await page.getByTestId("inbox-assistant-item-title-item-1").tap();
    await expect(page.getByTestId("inbox-assistant-item-detail-actions-item-1-approve")).toBeVisible();
    expect(writes).toEqual([]);
    await context.close();
  });

  // @covers FR-01.71
  test("phone: settings rows are one column, the stage is the shared switch and arrow keys send nothing", async ({ browser }) => {
    const { context, page } = await open(browser, "390", "assistant");
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.method() !== "GET") writes.push(`${r.method()} ${r.url()}`);
    });
    await page.getByRole("radio", {name:"Settings",exact:true}).click();
    await expect(page.getByTestId("assistant-settings")).toBeVisible();
    await page.getByTestId("nav-row-role").click();
    await expect(page.getByTestId("assistant-role-settings")).toBeVisible();
    const rows = await page.locator(".assistant-setting-link:visible").evaluateAll((els) =>
      els.map((el) => [...el.querySelectorAll(".assistant-row-copy strong, .assistant-row-copy small")].map((c) => Math.round(c.getBoundingClientRect().left))),
    );
    for (const lefts of rows) { expect(lefts).toHaveLength(2); expect(new Set(lefts).size).toBe(1); }
    expect(rows.length).toBeGreaterThan(0);
    await page.locator("summary").filter({hasText:"Autonomy"}).click();
    await expect(page.getByTestId("assistant-stage")).toHaveClass(/sw-seg/);
    await page.getByTestId("assistant-stage-proposes").focus();
    await expect(page.getByTestId("assistant-stage-proposes")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("assistant-stage-acts")).toBeFocused();
    await expect(page.getByTestId("assistant-stage-proposes")).toHaveAttribute("aria-checked", "true");
    expect(writes).toEqual([]);
    await context.close();
  });

  // @covers FR-01.71
  test("phone: back arrows, a document and an edit form as sheets, typed input kept when turned", async ({ browser }) => {
    const { context, page } = await open(browser, "390", "org");
    await page.getByRole("radio", {name:"Shared settings",exact:true}).click();
    await page.getByTestId("nav-row-practices").click();
    await page.getByTestId("org-shared-doc-view-conventions.md").tap();
    await expect(page.getByTestId("org-doc-viewer-modal")).toHaveClass(/sw-sheet/);
    await page.keyboard.press("Escape");
    await page.getByRole("radio", {name:"Team",exact:true}).click();
    await page.getByRole("radio", {name:"Chart",exact:true}).click();
    await page.getByTestId("org-chart-node").first().tap();
    await expect(page.getByTestId("assistant-waiting")).toBeVisible();
    await page.getByRole("radio", {name:"Settings",exact:true}).click();
    await page.getByTestId("nav-row-schedule").click();
    const edit = page.getByTestId("assistant-edit-wakes");
    await edit.tap();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveClass(/sw-sheet/);
    const field = dialog.locator("input[type=text], input:not([type]), textarea").first();
    await field.fill("typed before turning");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(field).toHaveValue("typed before turning");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press("Escape");
    await page.getByRole("button",{name:"Back to Assistant settings"}).tap();
    await page.getByTestId("assistant-back").tap();
    await expect(page).toHaveURL(/\/org$/);
    await page.getByTestId("page-back").tap();
    await expect(page).toHaveURL(/\/more$/);
    await context.close();
  });

  // @covers FR-01.71
  test("tablet sideways and desktop: a waiting item opens beside the page, as in the Inbox", async ({ browser }) => {
    for (const size of ["1180", "1440"] as const) {
      const { context, page } = await open(browser, size, "assistant");
      await page.getByTestId("inbox-assistant-item-title-item-1").click();
      await expect(page.getByTestId("assistant-detail-panel")).toContainText("Content plan, week 49");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("inbox-assistant-item-title-item-1")).toBeFocused();
      for (const section of ["Process", "Learning", "Settings"]) {
        await page.getByTestId("inbox-assistant-item-title-item-1").click();
        await expect(page.getByTestId("assistant-detail-panel")).toContainText("Content plan, week 49");
        await page.getByRole("radio",{name:section,exact:true}).click();
        await expect(page.getByTestId("assistant-detail-panel")).toBeEmpty();
        await page.getByRole("radio",{name:"Overview",exact:true}).click();
        await expect(page.getByTestId("assistant-detail-panel")).toBeEmpty();
      }
      await context.close();
    }
  });

  // @covers FR-01.71
  test("1440: a page state is a panel, not a white card on the photo; settings rows are the Settings page's rows", async ({ browser }) => {
    const { context, page } = await open(browser, "1440", "assistant");
    await page.getByRole("radio", {name:"Settings",exact:true}).click();
    await expect(page.getByTestId("assistant-settings").locator(".org-panel").first()).toBeVisible();
    await expect(page.locator(".assistant-setting-link").nth(1)).toHaveCSS("border-top-width", "1px");
    await page.goto("/org/assistants/nobody");
    const note = page.locator(".org-note");
    await expect(note).toBeVisible();
    await expect(note).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(note).not.toHaveCSS("color", "rgb(28, 25, 23)");
    await context.close();
  });

  // @covers FR-01.71
  test("phone: Back from an assistant returns to Org in the history, not to a second Org entry", async ({ browser }) => {
    const { context, page } = await open(browser, "390", "org");
    const before = await page.evaluate(() => history.length);
    await page.getByRole("radio", {name:"Team",exact:true}).click();
    await page.getByRole("radio", {name:"Chart",exact:true}).click();
    await page.getByTestId("org-chart-node").first().tap();
    await expect(page.getByTestId("assistant-back")).toBeVisible();
    await page.getByTestId("assistant-back").tap();
    await expect(page.getByTestId("org-chart-node").first()).toBeVisible();
    // A real step back keeps the assistant entry ahead; a replace would have overwritten it.
    await page.goForward();
    await expect(page).toHaveURL(/\/org\/assistants\//);
    expect(await page.evaluate(() => history.length)).toBe(before + 1);
    await context.close();
  });

  // @covers FR-01.71
  test("desktop form design references @modal-reference", async ({ browser, request }) => {
    test.skip(!SHOTS, "SW_SHOT_DIR not set");
    const project = await seedProject(request, { name: "Studio", adopted: true });
    const task = await seedTask(request, { title: "Prepare release notes", projectId: project.projectId, cwd: project.path });
    const context = await browser.newContext(SIZES["1440"]);
    try {
      const page = await context.newPage();
      const photo = (name: string) => page.screenshot({ path: path.join(SHOTS!, `1440-reference-${name}.png`), animations: "disabled" });
      await page.goto("/");
      await page.getByTestId("create-menu-cascade-trigger").click();
      await page.getByTestId(`create-menu-cascade-project-${project.projectId}`).click();
      await page.getByTestId(`create-menu-cascade-action-${project.projectId}-new-task`).press("Enter");
      await expect(page.getByTestId("new-issue-modal-new-task")).toBeVisible();
      await photo("new-task");

      await page.goto(`/tasks/${task.taskId}`);
      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByTestId("task-detail-menu-edit-task").click();
      await expect(page.getByTestId("edit-task-title-input")).toHaveValue("Prepare release notes");
      await photo("edit-task");

      await page.goto("/wizard/new");
      await expect(page.getByTestId("intent-wizard")).toBeVisible();
      await photo("start-intent");
    } finally {
      await context.close();
      await cleanupTaskCwd(request, task);
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.71
  test("review screenshots @review-shots", async ({ browser }) => {
    test.skip(!SHOTS, "SW_SHOT_DIR not set");
    test.setTimeout(240_000);
    mkdirSync(SHOTS!, { recursive: true });
    const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS!, `${name}.png`) });
    const widths: Size[] = process.env.SW_REVIEW_DESKTOP_ONLY ? ["1440"] : Object.keys(SIZES) as Size[];
    for (const size of widths) {
      if (size === "390" || size === "1440") {
        const reference = await browser.newContext(SIZES[size]);
        const referencePage = await reference.newPage();
        await referencePage.route("**/api/projects", (route) => route.fulfill({ json: { data: [{
          id: "review", name: "Studio", path: "C:/Synthetic/Studio", profile: "demo", status: "active", lastActive: AT, createdAt: AT,
        }] } }));
        await referencePage.route("**/api/external/tasks", (route) => route.fulfill({ json: { tasks: [{
          taskId: "review-card", sessionUuid: "11111111-1111-4111-8111-111111111111", cwd: "C:/Synthetic/Studio", pluginDirs: [],
          title: "Prepare release notes", projectId: "review", state: "draft", boardColumn: "backlog", createdAt: AT,
          inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
        }] } }));
        for (const [name, url] of Object.entries({ board: "/", triage: "/triage", inbox: "/inbox", settings: "/settings" })) {
          await referencePage.goto(url);
          await referencePage.waitForLoadState("networkidle");
          if (name === "board") await expect(referencePage.getByTestId("task-card-review-card")).toBeVisible();
          await shot(referencePage, `${size}-reference-${name}`);
        }
        await reference.close();
      }
      for (const name of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
        const { context, page } = await open(browser, size, name, true);
        if (name === "assistant") await expect(page.getByTestId("assistant-job-summary").getByText("Prepare clear release notes for the studio.", {exact:true})).toBeVisible();
        if (name === "org") await expect(page.getByText("Leadwright is running.")).toBeVisible();
        await shot(page, `${size}-${name}`);
        if (name === "assistant") {
          await page.getByRole("radio", {name:"Settings", exact:true}).click();
          await page.getByTestId("settings-nav-role").or(page.getByTestId("nav-row-role")).click();
          await page.locator("summary").filter({hasText:"Autonomy"}).click();
          await expect(page.getByTestId("assistant-stage")).toBeVisible();
          await page.getByTestId("assistant-stage").scrollIntoViewIfNeeded();
          await shot(page, `${size}-assistant-settings`);
          await page.getByRole("radio", {name:"Overview", exact:true}).click();
          await page.locator(".org-ground").evaluate((ground) => { ground.scrollTop = 0; });
        }
        // The same page with its scroller unrolled, so the whole content is on one picture.
        const height = await page.evaluate(() => {
          const s = [...document.querySelectorAll<HTMLElement>(".org-ground")][0];
          return s ? s.scrollHeight - s.clientHeight : 0;
        });
        if (height > 0) {
          await page.setViewportSize({ width: SIZES[size].viewport.width, height: SIZES[size].viewport.height + height });
          await page.waitForTimeout(300);
          await shot(page, `${size}-${name}-full`);
        }
        await context.close();
      }
      const { context, page } = await open(browser, size, "org");
      await page.getByRole("radio",{name:"Shared settings",exact:true}).click();
      await page.getByTestId("settings-nav-practices").or(page.getByTestId("nav-row-practices")).click();
      await page.getByTestId("org-shared-doc-view-conventions.md").click();
      await page.waitForTimeout(500);
      await shot(page, `${size}-org-document`);
      await context.close();
      const a = await open(browser, size, "assistant");
      await a.page.getByTestId("inbox-assistant-item-title-item-1").click();
      await a.page.waitForTimeout(500);
      await shot(a.page, `${size}-assistant-item`);
      await a.context.close();
      const e = await open(browser, size, "assistant", true);
      await e.page.getByRole("radio",{name:"Settings",exact:true}).click();
      await e.page.getByTestId("settings-nav-schedule").or(e.page.getByTestId("nav-row-schedule")).click();
      await e.page.getByTestId("assistant-edit-wakes").click();
      const dialog = e.page.getByRole("dialog", { name: "When it runs and what it delivers" });
      for (const groupName of ["When it runs", "What it delivers"]) {
        const group = dialog.getByRole("group", { name: groupName });
        await expect(group).toHaveCSS("background-color", "rgb(255, 255, 255)");
        const inset = await group.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const label = document.getElementById(element.getAttribute("aria-labelledby") ?? "");
          const title = label!.getBoundingClientRect();
          return { top: title.top - box.top, left: title.left - box.left };
        });
        expect(inset.top).toBeGreaterThanOrEqual(10);
        expect(inset.left).toBeGreaterThanOrEqual(10);
      }
      await expect(dialog.getByTestId("assistant-edit-save")).toBeInViewport();
      await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport();
      await expect(dialog.getByText(/Leadwright is not configured/)).toHaveCount(0);
      await expect(dialog.getByRole("radio", { name: "On a schedule", checked: true })).toHaveCSS("accent-color", "rgb(14, 122, 107)");
      await e.page.waitForTimeout(500);
      await shot(e.page, `${size}-assistant-edit`);
      await e.context.close();
    }
  });
});
