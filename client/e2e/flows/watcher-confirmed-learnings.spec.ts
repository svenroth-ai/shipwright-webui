import { creatorSocket } from "../helpers/creator-socket";
import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { overflow } from "../helpers/settings-measure";

const root = guardedLeadsRoot();
const decisionId = (number:number) => `D${(number * 0x045d9f3b >>> 0).toString(16).toUpperCase().padStart(8,"0")}${"0".repeat(24)}`;
for (const [width, height, touch] of [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const) {
  test.describe("Bundled watcher learning at " + width, { tag: "@FR-01.71" }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });
    test.beforeEach(() => {
      removeLeadsPath(root);
      mkdirSync(path.join(root, "planner"), { recursive: true });
      const state = JSON.parse(leadwrightStateJson({ planner: { name: "Release watcher", watcherFocus: "Learn release practices.", stage: "watches" } }));
      state.assistants.planner.skill = "leadwright-observer";
      writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), JSON.stringify(state));
      writeFileSync(path.join(root, "decision_log.md"), "## D78C44D47000000000000000000000000 [2026-12-21T09:00:00Z] planner\n\n- Put the decision first.\n" + Array.from({length:24},(_,i) => `\n## ${decisionId(i+2)} [2026-12-21T09:00:00Z] planner\n\n- Review practice ${i+2}.\n`).join(""));
    });
    test.afterEach(() => removeLeadsPath(root));
    test("recovery preserves creation from D learning and offers no bundled skill mutation", async ({ page }, info) => {
      let recovered = false;
      const creatorCalls: string[] = [];
      const prohibited: string[] = [];
      const line = { line: 1, hash: "a".repeat(16), valid: true, folded: false,
        text: "- 2026-12-21 [source=operator scope=lead]: Put the decision first. → decision_log.md D78C44D47000000000000000000000000 (learning.release)" };
      const lines = [line, ...Array.from({length:24},(_,index) => {
        const number = index+2;
        const decision = decisionId(number);
        return { line:number, hash:number.toString(16).padStart(16,"0"), valid:true, folded:false,
          text:`- 2026-12-21 [source=operator scope=lead]: Review practice ${number}. Explain the expected result in simple words, make the check visible, and keep the operator's exceptions when preparing a release for another team. → decision_log.md ${decision} (learning.case-${number})` };
      })];
      await page.route("**/api/org/leads/planner/**", route => {
        const endpoint = new URL(route.request().url()).pathname;
        if (endpoint.endsWith("/skill-overview")) return route.fulfill({ json: { skill: "leadwright-observer", baseline: "absent", capabilitiesExcerpt: false,
          intent: { purpose: "Learn how the operator works.", source: "written", confirmed: true, capabilities: [], scenarios: [], nonGoals: [] } } });
        if (endpoint.endsWith("/messages")) return route.fulfill({ json: { messages: [], total: 0 } });
        if (endpoint.endsWith("/learnings/list")) return route.fulfill({ json: { lines: recovered ? lines : [], unfolded: recovered ? lines.length : 0, listHash: "0123456789abcdef", remind: false } });
        if (endpoint.endsWith("/learnings/reconcile")) { recovered = true; return route.fulfill({ json: { promoted: 1, pending: 0, tooLong: 0 } }); }
        if (endpoint.endsWith("/skill/improve") || endpoint.endsWith("/skill/evolve")) {
          prohibited.push(endpoint); return route.fulfill({ status: 403, json: { error: "denied" } });
        }
        return route.fallback();
      });
      await page.route("**/api/org/assistants/planner/communication", route =>
        route.fulfill({ json: { rev: 1, enabled: true, recipients: [], people: [] } }));
      let revision = 0, turn = 0, inspections = 0, opens = 0;
      let refuseResume = false;
      const prompt = "Create a UX skill from these 25 learnings. Focus on accessibility, layout and motion.";
      const response = "**The draft is ready for review.** I mapped all 25 selected learnings to six capabilities. The skill would review a sign-up form like this:\n\n- **Labels** stay visible as you type.\n- **Keyboard focus** stays visible as you move between fields.\n- **Motion** respects reduced motion settings.\n\nOpen a capability to inspect the learning evidence. You can still ask for changes before saving.";
      const messages = [{role:"user",text:prompt},{role:"assistant",text:response}];
      const capabilities = ["Layout and spacing", "Typography and contrast", "Keyboard and focus", "Forms and feedback", "Responsive design with a long name that can wrap naturally", "Motion and animation"];
      const treatments = ["Keep related fields together.","Keep all text readable.","Preserve visible keyboard focus.","Use visible labels and specific feedback.","Check narrow and wide screens.","Respect reduced motion."];
      const groups = [[1,2,3,4,5],[6,7,8,9],[10,11,12,13],[14,15,16,17,18],[19,20,21,22],[23,24,25]];
      const coverage = groups.map((rows,i)=>({lines:rows,capability:i+1,treatment:treatments[i],unresolved:false}));
      const plan = {name:"ux-designer", intent:"Review digital experiences for clarity, accessibility and consistency across desktop and mobile.",
        capabilities, scenarios:["Review a signup form and propose a testable improvement."], boundaries:["Never publish changes."], instructions:treatments.join("\n")};
      const research = {sources:[{title:"W3C: Focus Visible",url:"https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html",finding:"Keep keyboard focus visible."},
        {title:"W3C: Contrast",url:"https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html",finding:"Use sufficient text contrast."},
        {title:"W3C: Animation from Interactions",url:"https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html",finding:"Support reduced motion."}]};
      const workspace = {id:"01234567-2222-4333-8444-555555555555",directory:"C:/Synthetic/authoring",draft:"draft.json"};
      const source = {assistantId:"planner",learnings:lines.map(({line,hash})=>({line,hash}))};
      const summary = {intent:plan.intent,capabilities,openQuestions:[]};
      const draft = () => revision ? {revision,messages:[],workspace,ready:revision===2,summary,source,
        ...(revision===2 ? {plan,coverage,research,audit:"The skill has clear scope and all selected learnings are represented."} : {}),costUsd:null}
        : {revision:0,messages:[],ready:false,costUsd:null};
      await creatorSocket(page, () => messages.slice(0,turn*2), message => { expect(message).toBe(prompt); turn++; });
      await page.route("**/api/org/skill-creator/chat",route=>{
        opens++;
        expect(route.request().postDataJSON().source).toEqual(source);
        if (refuseResume) return route.fulfill({status:502,json:{error:"leadwright_failed",reason:"creator-evidence-unavailable"}});
        if(!revision) revision=1;
        return route.fulfill({json:{id:"creator-test",draft:draft()}});
      });
      await page.route("**/api/org/skill-creator/chat/*/summary",route=>route.fulfill({json:{summary:turn?summary:null,revision}}));
      await page.route("**/api/org/skill-creator", route => {
        const request = route.request().postDataJSON();
        if (request.action === "listDrafts") return route.fulfill({ json: { drafts: [] } });
        creatorCalls.push(request.action);
        if (request.action === "inspect") {
          expect(request.source).toEqual(source);
          inspections++;
          if (inspections === 1) return route.fulfill({status:502,json:{error:"leadwright_failed",reason:"creator-evidence-unavailable"}});
          return route.fulfill({ json: { problems: [] } });
        }
        if (request.action === "import") { expect(request).toEqual({action:"import",revision:1,workspaceId:workspace.id}); revision=2; }
        if (request.action === "read" || request.action === "import") return route.fulfill({json:draft()});
        return route.fulfill({ status: 403, json: { error: "synthetic_only" } });
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/org/assistants/planner");
      await page.getByRole("radio", { name:/^Learning(?: \(\d+ new\))?$/ }).click();
      const learningSummary = page.locator(".assistant-confirmed-detail > summary");
      await expect(learningSummary.getByText("25 confirmed · Create a skill")).toBeVisible();
      await page.screenshot({path:info.outputPath("watcher-collapsed.png"),animations:"disabled"});
      await learningSummary.click();
      await expect(learningSummary.getByText("25 confirmed · Create a skill")).not.toBeVisible();
      const sheet = page.getByTestId("assistant-learned");
      await expect(sheet.getByRole("button", { name: "Retry recovery" })).toHaveCount(0);
      await expect(sheet.getByText("Put the decision first.", { exact: true })).toBeVisible();
      const sourceSummary = sheet.locator(".assistant-source > summary").first();
      await sourceSummary.click();
      await expect(sheet.getByText(/Confirmed by you/).first()).toBeVisible();
      expect(await overflow(page)).toEqual([]);
      await sourceSummary.click();
      await expect(sheet.getByRole("button", { name: "Create a skill from learnings" })).toBeVisible();
      expect(await page.getByRole("button", { name: "Suggestions" }).count()).toBe(0);
      expect(await page.getByText("Advanced model task", { exact: true }).count()).toBe(0);
      expect(await page.getByRole("button", { name: "Check against baseline" }).count()).toBe(0);
      await expect(page.getByTestId("org-decisions-proposed-empty")).toHaveCount(0);
      await expect(page.getByText(/Create (a )?skill from learnings/i)).toHaveCount(1);
      await expect(sheet.getByText("25 awaiting review")).toBeVisible();
      await page.locator(".assistant-confirmed-detail > summary").evaluate(el => el.scrollIntoView({block:"start"}));
      expect(prohibited).toEqual([]);
      expect(await overflow(page)).toEqual([]);
      await page.screenshot({ path: info.outputPath("watcher-confirmed.png"), animations: "disabled" });
      await sheet.getByRole("button", { name: "Create a skill from learnings" }).click();
      const creator = page.getByTestId("learning-skill");
      await expect(creator.getByText("D78C44D47")).toBeVisible();
      await expect(creator.getByRole("button",{name:"Skill",exact:true})).toHaveCount(0);
      const list = creator.getByLabel("Confirmed learnings");
      await expect(list.getByRole("checkbox")).toHaveCount(25);
      expect(await list.locator("label").evaluateAll(rows => rows.every((row,i) => { const text = row.querySelector("span")!.getBoundingClientRect(); const box = row.getBoundingClientRect(); return text.bottom <= box.bottom + 1 && (i===0 || text.top >= rows[i-1]!.querySelector("span")!.getBoundingClientRect().bottom - 1); }))).toBe(true);
      await expect(creator.getByText("25 of 25 personal learnings selected")).toBeVisible();
      await page.screenshot({ path: info.outputPath("watcher-creator-sources.png"), animations: "disabled" });
      await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await expect(list.getByRole("checkbox").last()).toBeInViewport();
      await page.screenshot({ path: info.outputPath("watcher-creator-sources-last.png"), animations: "disabled" });
      await list.evaluate(el => { el.scrollTop = 0; });
      await creator.getByRole("button", { name: "Continue" }).click();
      await expect(creator.getByRole("alert")).toContainText("Your selection is unchanged");
      await expect(creator.getByRole("checkbox", { checked: true })).toHaveCount(25);
      await page.screenshot({path:info.outputPath("evidence-unavailable.png"),animations:"disabled"});
      await creator.getByRole("button", {name:"Check again"}).click();
      await expect(page.getByLabel("Message Claude")).toBeVisible();
      await expect(page.getByText(/I’ll use your 25 selected learnings and learning focus/)).toBeVisible();
      await expect(creator).toHaveCount(0);
      expect(creatorCalls.filter(action=>action!=="read")).toEqual(["inspect", "inspect"]);
      await page.screenshot({ path: info.outputPath("watcher-creator-chat.png"), animations: "disabled" });
      const composer = page.getByLabel("Message Claude");
      await composer.fill(prompt);
      await page.getByRole("button", {name:"Back",exact:true}).click();
      await creator.getByRole("button", {name:"Cancel",exact:true}).click();
      refuseResume = true;
      await sheet.getByRole("button", {name:"Resume skill conversation"}).click();
      await expect(page.getByRole("alert").filter({hasText:"Your selection and saved conversation are kept"})).toBeVisible();
      await page.screenshot({path:info.outputPath("resume-evidence-unavailable.png"),animations:"disabled"});
      const previousOpens = opens;
      refuseResume = false;
      await page.getByRole("button", {name:"Check again",exact:true}).click();
      await expect(composer).toHaveValue(prompt);
      expect(opens).toBe(previousOpens + 1);
      await page.screenshot({path:info.outputPath("resume-recovered.png"),animations:"disabled"});
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByText("The draft is ready for review.",{exact:true})).toBeVisible();
      await expect(page.getByRole("button",{name:"Save skill",exact:true})).toHaveCount(0);
      if(width<1024) await page.getByRole("button",{name:/Skill overview/}).click();
      await page.getByRole("button",{name:"Prepare skill",exact:true}).click();
      if(width<1024) await page.getByTestId("creator-overview-sheet").getByRole("button",{name:"Close",exact:true}).click();
      const toggle = page.getByRole("button", { name: /Skill overview/ });
      const panel = width < 1024 ? page.getByTestId("creator-overview-sheet") : page.getByRole("complementary", {name:"Skill overview"});
      const pending = "Please keep this unsent revision.";
      await composer.fill(pending);
      if (width < 1024) {
        await expect(toggle).toHaveText(/Ready for review/);
        await page.screenshot({path:info.outputPath("overview-unsent.png"), animations:"disabled"});
        await toggle.click();
        await expect(panel).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(panel).toHaveCount(0);
        await expect(toggle).toBeFocused();
        await expect(composer).toHaveValue(pending);
        await toggle.click();
      }
      const save=panel.getByRole("button",{name:"Save skill",exact:true});
      await expect(save).toBeDisabled();
      if(width<1024)await panel.getByRole("button",{name:"Close",exact:true}).click();
      await composer.fill("");
      await composer.blur();
      if(width<1024){
        await page.screenshot({path:info.outputPath("overview-collapsed.png"),animations:"disabled"});
        await toggle.click();
      }
      await expect(save).toBeEnabled();
      await expect(panel.getByText("25 of 25 used", {exact:true})).toBeVisible();
      await expect(panel.getByText("3 sources", {exact:true})).toBeVisible();
      await expect(panel.getByText("5 learnings", {exact:true}).first()).toBeVisible();
      expect(await panel.locator(".creator-overview-row > summary").evaluateAll(rows=>rows.every(row=>row.getBoundingClientRect().height>=44&&row.getBoundingClientRect().width>=44))).toBe(true);
      await page.screenshot({path:info.outputPath("overview.png"), animations:"disabled"});
      const capability = panel.locator(".creator-overview-row").filter({has:page.getByText("Layout and spacing",{exact:true})});
      await capability.locator(":scope > summary").click();
      await expect(capability.getByText("Put the decision first.",{exact:false})).toBeVisible();
      await expect(capability.getByText("D78C44D47",{exact:true})).toBeVisible();
      await expect(capability.getByText("From 5 learnings",{exact:true})).toBeVisible();
      await page.screenshot({path:info.outputPath("capability.png"), animations:"disabled"});
      await capability.locator(":scope > summary").focus();
      await page.keyboard.press("Enter");
      await expect(capability).not.toHaveAttribute("open", "");
      const allLearnings = panel.locator(".creator-overview-row").filter({has:page.getByText("Learnings",{exact:true})});
      await allLearnings.locator(":scope > summary").click();
      await allLearnings.getByText(/Review practice 25\./).scrollIntoViewIfNeeded();
      await expect(allLearnings.getByText(/Review practice 25\./)).toBeInViewport();
      expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await page.screenshot({path:info.outputPath("all-learnings.png"),animations:"disabled"});
      await allLearnings.locator(":scope > summary").click();
      await panel.locator(".creator-overview-row > summary").filter({hasText:"Prompt review"}).scrollIntoViewIfNeeded();
      await panel.locator(".creator-overview-row > summary").filter({hasText:"Prompt review"}).click();
      await expect(panel.getByText("The skill has clear scope and all selected learnings are represented.",{exact:true})).toBeVisible();
      await expect(save).toBeInViewport();
      await page.screenshot({path:info.outputPath("review.png"), animations:"disabled"});
      if(width===390){
        await panel.getByRole("button",{name:"Close",exact:true}).click();
        await composer.fill(pending);
        await page.setViewportSize({width:1180,height:820});
        await expect(page.getByRole("complementary",{name:"Skill overview"})).toBeVisible();
        await expect(composer).toHaveValue(pending);
        await page.setViewportSize({width,height});
        await expect(toggle).toBeVisible();
        await expect(composer).toHaveValue(pending);
      }
    });
  });
}
