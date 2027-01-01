/*
 * New-assistant wizard (assistant-sessions WU 9A, AS-13; replaces the legacy
 * seven-question lead wizard, W14). Real-browser smoke: the Org page's
 * "New assistant" CTA opens the wizard at step 1, the operator reaches the
 * skill check, and, since this E2E stack configures no Leadwright checkout,
 * the synchronous check says Leadwright is not configured instead of showing
 * a result; nothing can be finished. No Leadwright process runs here: the
 * CLI-backed paths are covered by the server route tests with a faked client.
 */
import { test, expect, type Locator } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { contrastRatio } from "../helpers/contrast";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

// The isolated E2E stack points HOME at a fresh temp dir, so `~/.claude/leads`
// resolves per-worker rather than touching a real leads directory.
const LEADS_ROOT = guardedLeadsRoot();
const STATE_PATH = path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE);

test.describe("New-assistant wizard", () => {
  test.beforeEach(() => {
    mkdirSync(LEADS_ROOT, { recursive: true });
    writeFileSync(STATE_PATH, leadwrightStateJson({ "content-planner": { name: "Content planner", stage: "acts" } }), "utf8");
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.73
  test("the Org page's New assistant CTA opens the wizard at step 1", async ({ page }) => {
    await page.goto("/org");
    await page.getByTestId("org-new-lead-button").click();
    await expect(page).toHaveURL(/\/org\/new-lead$/);
    await expect(page.getByTestId("lead-setup-wizard")).toBeVisible();
    await expect(page.getByTestId("assistant-wizard-step-purpose")).toBeVisible();
  });

  // @covers FR-01.73
  test("clean start choices with saved drafts and usable folder input at compact keyboard height", async ({page}, info) => {
    await page.setViewportSize({width:390,height:844});
    let reads=0;
    await page.route("**/api/org/skill-creator",route=>{
      reads++;
      return route.fulfill({json:{drafts:[{draftId:"12345678-1234-4123-8123-123456789abc",revision:1,setupRevision:1,title:"Saved synthetic setup"}],sourceDrafts:true}});
    });
    await page.goto("/org/new-lead");
    await expect(page.getByRole("heading",{name:"How would you like to start?"})).toBeVisible();
    await expect(page.getByText("Saved synthetic setup")).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Assistant Creator"})).toHaveCount(0);
    expect(reads).toBe(0);
    await page.screenshot({path:info.outputPath("clean-start-390.png")});
    await page.getByTestId("assistant-wizard-existing").click();
    await page.getByTestId("assistant-wizard-skill-folder-opt").click();
    await page.setViewportSize({width:390,height:460});
    const folder=page.getByTestId("assistant-wizard-skill-folder");
    await folder.focus();
    await folder.fill("C:/Synthetic/Skills/accessible-forms");
    await expect(folder).toBeInViewport({ratio:1});
    await expect(folder).toBeFocused();
    await expect(page.getByRole("button",{name:"Assistant Creator"})).toHaveCount(0);
    await page.screenshot({path:info.outputPath("folder-keyboard-390.png")});
    const next=page.getByTestId("assistant-wizard-next");
    await next.scrollIntoViewIfNeeded();
    await expect(next).toBeInViewport({ratio:1});
    await expect(next).toBeEnabled();
    await page.screenshot({path:info.outputPath("folder-next-390.png")});
    await page.getByTestId("assistant-wizard-back").click();
    await expect(page.getByRole("heading",{name:"How would you like to start?"})).toBeVisible();
    expect(reads).toBe(0);
  });

  // @covers FR-01.73
  test("leaving during the creator catalogue check never redirects back into the wizard", async ({page}) => {
    await page.setViewportSize({width:390,height:844});
    let release!:()=>void;
    const delayed=new Promise<void>(resolve=>{release=resolve;});
    let started!:()=>void;
    const requested=new Promise<void>(resolve=>{started=resolve;});
    await page.route("**/api/org/skill-creator",async route=>{
      started();
      await delayed;
      await route.fulfill({json:{drafts:[],sourceDrafts:true}});
    });
    // Force a cold, slow lazy route so the old wizard remains mounted when its
    // catalogue request completes, even though the browser has already left.
    let releaseOrg!:()=>void;
    const orgLoading=new Promise<void>(resolve=>{releaseOrg=resolve;});
    let orgRequested!:()=>void;
    const orgChunk=new Promise<void>(resolve=>{orgRequested=resolve;});
    await page.route(/\/assets\/OrgPage-[^/]+\.js$/,async route=>{
      orgRequested();
      await orgLoading;
      await route.continue();
    });
    await page.goto("/org/new-lead");
    await page.getByRole("button",{name:/Create a new skill/}).click();
    await requested;
    try {
      await expect(page.getByText("Opening a new Creator conversation…")).toBeVisible();
      await page.getByRole("button",{name:"Back to Org"}).click();
      await expect(page).toHaveURL(/\/org$/);
      await orgChunk;
      const response=page.waitForResponse(r=>r.url().endsWith("/api/org/skill-creator"));
      release();
      await response;
      releaseOrg();
      await expect(page.getByTestId("org-new-lead-button")).toBeVisible();
      await expect(page).toHaveURL(/\/org$/);
      await expect(page.getByRole("dialog",{name:"Assistant Creator"})).toHaveCount(0);
    } finally {release();releaseOrg();}
  });

  // @covers FR-01.73
  test("starts a fresh creator from Org and resumes saved conversations from Chat only", async ({page}, info) => {
    await page.setViewportSize({width:390,height:844});
    const savedId="12345678-1234-4123-8123-123456789abc";
    let saved=true;
    const actions:string[]=[];
    await page.route("**/api/org/skill-creator",route=>{
      const body=route.request().postDataJSON();
      actions.push(body.action);
      if(body.action==="listDrafts") return route.fulfill({json:{drafts:saved?[{draftId:savedId,revision:1,setupRevision:1,title:"Saved synthetic setup"}]:[],sourceDrafts:true}});
      if(body.action==="setupRead") return route.fulfill({json:{draftId:body.draftId,setupRevision:0,setup:null}});
      return route.fulfill({json:{revision:0,messages:[],ready:false,costUsd:null}});
    });
    await page.route("**/api/org/skill-creator/chat",route=>route.fulfill({status:503,json:{error:"creator_unavailable"}}));
    await page.route("**/api/org/assistant-chats",route=>route.fulfill({json:{conversations:[],contexts:[]}}));
    await page.goto("/org/new-lead");
    await expect(page.getByRole("heading",{name:"How would you like to start?"})).toBeVisible();
    await expect(page.getByText("Saved synthetic setup")).toHaveCount(0);
    await page.getByRole("button",{name:/Create a new skill/}).click();
    await expect(page).toHaveURL(/\/org\/new-lead\?draft=[a-f0-9-]{36}$/);
    expect(page.url()).not.toContain(savedId);
    await expect(page.locator(".creator-head")).toBeVisible();
    await page.getByRole("button",{name:/Skill overview/}).click();
    const overview=page.getByTestId("creator-overview-sheet");
    await expect(overview).toBeVisible();
    await page.setViewportSize({width:390,height:460});
    const access=overview.getByLabel("Requested access");
    await access.focus();
    await access.fill("C:/Synthetic/design-reference");
    await expect(access).toBeInViewport({ratio:1});
    await expect(access).toBeFocused();
    await page.screenshot({path:info.outputPath("creator-summary-keyboard-390.png")});
    const saveSetup=overview.getByRole("button",{name:"Save setup"});
    await saveSetup.scrollIntoViewIfNeeded();
    await expect(saveSetup).toBeInViewport({ratio:1});
    await expect(saveSetup).toBeEnabled();
    await page.screenshot({path:info.outputPath("creator-summary-actions-390.png")});
    await page.setViewportSize({width:1440,height:900});
    const desktopOverview=page.getByRole("complementary",{name:"Skill overview"});
    await expect(desktopOverview.getByLabel("Requested access")).toHaveValue("C:/Synthetic/design-reference");
    await expect(desktopOverview.getByRole("button",{name:"Save setup"})).toBeEnabled();
    await expect(desktopOverview.getByRole("button",{name:"Continue setup"})).toBeDisabled();
    await desktopOverview.getByRole("button",{name:"Save setup"}).scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath("creator-summary-resized-1440.png"),animations:"disabled"});
    await page.setViewportSize({width:390,height:844});
    await expect(overview).toBeVisible();
    await expect(overview.getByLabel("Requested access")).toHaveValue("C:/Synthetic/design-reference");
    await expect(overview.getByRole("button",{name:"Save setup"})).toBeEnabled();
    await expect(overview.getByRole("button",{name:"Continue setup"})).toBeDisabled();
    await overview.getByLabel("Requested access").scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath("creator-summary-resized-390.png"),animations:"disabled"});
    await page.keyboard.press("Escape");
    await page.setViewportSize({width:390,height:844});
    await page.locator(".creator-head").getByRole("button",{name:"Back",exact:true}).click();
    await expect(page).toHaveURL(/\/org\/new-lead$/);
    await page.goto("/chat");
    await page.getByRole("radio",{name:"Assistants",exact:true}).click();
    const creator=page.getByRole("region",{name:"Assistant Creator"});
    await creator.getByRole("button",{name:"Assistant Creator"}).click();
    await expect(creator.getByRole("link",{name:"Saved synthetic setup"})).toHaveAttribute("href","/org/new-lead?draft="+savedId);
    await expect(creator.getByRole("button",{name:"Choose an assistant"})).toHaveCount(0);
    for (const [width,height] of [[390,844],[820,1180],[1440,900]]) {
      await page.setViewportSize({width,height});
      await expect(creator.getByRole("button",{name:"New conversation"})).toBeVisible();
      await page.screenshot({path:info.outputPath(`creator-compact-${width}.png`)});
    }
    await page.setViewportSize({width:390,height:844});
    await creator.getByRole("button",{name:"New conversation"}).click();
    await expect(creator.getByRole("link",{name:"Create an assistant"})).toHaveAttribute("href",/\/org\/new-lead\?draft=/);
    await expect(creator.getByRole("button",{name:"Choose an assistant"})).toBeVisible();
    await page.screenshot({path:info.outputPath("creator-options-390.png")});
    saved=false;
    await page.reload();
    await page.getByRole("radio",{name:"Assistants",exact:true}).click();
    await creator.getByRole("button",{name:"Assistant Creator"}).click();
    await expect(creator.getByRole("link",{name:"Saved synthetic setup"})).toHaveCount(0);
    await expect(creator.getByRole("button",{name:"New conversation"})).toBeVisible();
    expect(actions.every(action=>["listDrafts","read","setupRead"].includes(action))).toBe(true);
  });

  // @covers FR-01.73
  test("saved skill waits for dirty setup across resize and a failed setup save", async ({page},info) => {
    await page.setViewportSize({width:390,height:844});
    const draftId="12345678-1234-4123-8123-123456789abc";
    const setup={draftId,setupRevision:1,setup:{name:"Original synthetic assistant"}};
    const plan={name:"synthetic-check",intent:"Check a brief.",capabilities:["Review a brief"],scenarios:["Review a synthetic brief."],instructions:"Check the brief.",boundaries:["Do not publish."]};
    const saved={revision:3,messages:[],ready:false,costUsd:null,plan,folder:"C:/Synthetic/Skills/synthetic-check"};
    let attempts=0;
    let release!:()=>void;
    const delayed=new Promise<void>(resolve=>{release=resolve;});
    await page.route("**/api/org/skill-creator",async route=>{
      const request=route.request().postDataJSON();
      if(request.action==="setupRead")return route.fulfill({json:setup});
      if(request.action==="setupSave"){
        expect(request.draftId).toBe(draftId);
        expect(request.setupRevision).toBe(1);
        if(++attempts===1){await delayed;return route.fulfill({status:409,json:{error:"conflict"}});}
        return route.fulfill({json:{draftId,setupRevision:2,setup:request.setup}});
      }
      return route.fulfill({json:saved});
    });
    await page.goto("/org/new-lead?draft="+draftId);
    const sheet=page.getByTestId("creator-overview-sheet");
    const proceed=page.getByRole("button",{name:"Continue to skill check"});
    await expect(proceed).toBeEnabled();
    await sheet.getByLabel("Assistant name").fill("Edited synthetic assistant");
    await expect(proceed).toBeDisabled();
    await expect(page.getByText("Save setup above before continuing to the skill check.")).toBeVisible();
    await page.screenshot({path:info.outputPath("saved-skill-dirty-390.png"),animations:"disabled"});
    await page.setViewportSize({width:1440,height:900});
    const desktop=page.locator("aside.creator-overview");
    await expect(desktop.getByLabel("Assistant name")).toHaveValue("Edited synthetic assistant");
    await expect(proceed).toBeDisabled();
    await page.screenshot({path:info.outputPath("saved-skill-dirty-1440.png"),animations:"disabled"});
    await desktop.getByRole("button",{name:"Save setup"}).click();
    try {
      await expect(page.getByText("Wait for the setup draft to finish saving.")).toBeVisible();
      await page.setViewportSize({width:390,height:844});
      await expect(sheet).toBeVisible();
      await expect(proceed).toBeDisabled();
      release();
      await expect(page.getByText(/Could not save or load the setup/)).toBeVisible();
      await expect(sheet.getByLabel("Assistant name")).toHaveValue("Edited synthetic assistant");
      await expect(proceed).toBeDisabled();
      await sheet.getByRole("button",{name:"Save setup"}).click();
      await expect(proceed).toBeEnabled();
      expect(attempts).toBe(2);
      await page.screenshot({path:info.outputPath("saved-skill-clean-390.png"),animations:"disabled"});
      await proceed.click();
      await expect(page.getByTestId("assistant-wizard-step-check")).toBeVisible();
    } finally {release();}
  });

  // @covers FR-01.73
  test("reaches the skill check; with no Leadwright checkout configured it says so and offers no result", async ({ page }) => {
    await page.goto("/org/new-lead");
    await page.getByTestId("assistant-wizard-existing").click();

    await expect(page.getByTestId("assistant-wizard-step-skill")).toBeVisible();
    // The existing assistant's skill is offered without typing anything.
    await expect(page.getByTestId("assistant-wizard-skill-opt")).toHaveCount(1);
    await expect(page.getByTestId("assistant-wizard-skill-opt")).toContainText("content-planner");
    await page.getByTestId("assistant-wizard-skill-opt").first().click();
    await page.getByTestId("assistant-wizard-next").click();

    await expect(page.getByTestId("assistant-wizard-step-check")).toBeVisible();
    await expect(page.getByTestId("assistant-wizard-check-error")).toContainText("Leadwright is not configured", { timeout: 15_000 });
    await expect(page.getByTestId("assistant-wizard-check-result")).toHaveCount(0);
    await expect(page.getByTestId("assistant-wizard-next")).toBeDisabled();
  });
});


async function verifySkillContrast(panel: Locator) {
  const ratios = await panel.evaluate((root) => Array.from(root.querySelectorAll("h1, .ol, .od, label, input:not([type=checkbox]), .aw-muted, .aw-int-i, .aw-int-i code, .aw-int-p, .aw-link, .aw-error, summary, button[data-testid='assistant-wizard-back'], button[data-testid='assistant-wizard-next']:not(:disabled)"))
    .filter((el) => el.getClientRects().length)
    .map((el) => {
      let surface = el;
      while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
      return [getComputedStyle(el).color, getComputedStyle(surface).backgroundColor, el.textContent?.trim() || el.getAttribute("id") || "Input"] as const;
    }));
  expect(ratios.length).toBeGreaterThan(3);
  for (const [fg, bg, label] of ratios) expect(contrastRatio(fg, bg), `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
}

for (const [width, height] of [[390, 844], [820, 1180], [1180, 820], [1440, 900]] as const) {
  test.describe(`Existing skill contrast at ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 1440 });
    test.beforeEach(() => {
      mkdirSync(LEADS_ROOT, { recursive: true });
      writeFileSync(STATE_PATH, leadwrightStateJson({ "content-planner": { name: "Content planner", stage: "acts" } }), "utf8");
    });
    test.afterEach(() => removeLeadsPath(LEADS_ROOT));

    // @covers FR-01.73
    test("keeps the skill picker, path, checks and optional improvement readable", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      let fail = true;
      await page.route("**/api/org/assistants/skill-check?*", async (route) => {
        if (fail) return route.fulfill({ status: 503, json: { error: "leadwright_unavailable" } });
        return route.fulfill({ json: {
          skill: "content-planner", durationMs: 4, underControl: false, changedSinceControl: false,
          intent: { purpose: "Plan one brief per active project.", source: "derived", confirmed: false,
            capabilities: [{ id: "CAP-1", text: "Collect confirmed decisions." }], scenarios: [{ id: "SCN-1", text: "Put open decisions first." }],
            nonGoals: [{ id: "NG-1", text: "Never publish the brief." }] },
        } });
      });
      await page.goto("/org/new-lead");
      await page.getByTestId("assistant-wizard-existing").click();
      const pick = page.getByTestId("assistant-wizard-step-skill");
      await expect(pick.getByTestId("assistant-wizard-skill-opt")).toBeVisible();
      await page.screenshot({ path: info.outputPath(`existing-skill-${width}.png`), animations: "disabled" });
      await verifySkillContrast(pick);
      await pick.getByTestId("assistant-wizard-skill-folder-opt").click();
      await pick.getByTestId("assistant-wizard-skill-folder").fill("C:/Synthetic/Skills/content-planner");
      await verifySkillContrast(pick);
      await page.screenshot({ path: info.outputPath(`skill-folder-${width}.png`), animations: "disabled" });
      await pick.getByTestId("assistant-wizard-skill-opt").click();
      await expect(pick.getByRole("button", { name: "Create a new skill from these instructions" })).toBeVisible();
      await verifySkillContrast(pick);
      await pick.getByTestId("assistant-wizard-next").click();
      const check = page.getByTestId("assistant-wizard-step-check");
      await expect(check.getByRole("alert")).toBeVisible();
      await verifySkillContrast(check);
      fail = false;
      await check.getByRole("button", { name: "Check again" }).click();
      await expect(check.getByText("Plan one brief per active project.")).toBeVisible();
      await check.getByText("Capabilities, examples and limits").click();
      await expect(check.getByRole("button", { name: "Create a new skill from these instructions" })).toBeVisible();
      await verifySkillContrast(check);
      await page.screenshot({ path: info.outputPath(`skill-check-${width}.png`), animations: "disabled" });
      let submitted = 0;
      const snapshotDirectory = "C:/Synthetic/Skills/.env.leadwright-skill-backup-example/submission-example/files";
      await page.route("**/api/org/assistants/skill-check-task", async (route) => {
        expect(route.request().postDataJSON()).toEqual({ skill: "content-planner" });
        submitted++;
        return route.fulfill({ json: { assistant: "content-planner", skill: "content-planner", taskId: "task-fixture", snapshotDirectory } });
      });
      await check.getByText("Analyse the existing skill’s intent").click();
      expect(submitted).toBe(0);
      await check.getByRole("button", { name: "Create protected Board draft" }).click();
      const receipt = check.getByText(snapshotDirectory, { exact: true });
      await expect(receipt).toBeVisible();
      expect(submitted).toBe(1);
      await check.getByText(/On the host, copy these files/).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`skill-snapshot-${width}.png`), animations: "disabled" });
    });
  });
}
