import { chooseMenu } from "../helpers/chooseMenu";
import { expect, test } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { creatorSocket } from "../helpers/creator-socket";
import { contrastRatio } from "../helpers/contrast";

const root = guardedLeadsRoot();
const sizes = [[390, 844, true], [820, 1180, true], [1180, 820, true], [1440, 900, false]] as const;


for (const [width, height, touch] of sizes) {
  test.describe("Skill creator at " + width, { tag: ["@FR-01.84", "@FR-01.73"] }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: width === 390 });
    test.beforeEach(() => {
      removeLeadsPath(root);
      mkdirSync(path.join(root, "planner"), { recursive: true });
      const state = JSON.parse(leadwrightStateJson({
        planner: { name: "Studio planner", stage: "watches" }, writer: { name: "Studio writer", stage: "watches" },
      }));
      state.assistants.planner.skill = state.assistants.writer.skill = "studio";
      writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), JSON.stringify(state));
    });
    test.afterEach(() => removeLeadsPath(root));


    test("resumes the interview, reviews a proposal, then checks the saved skill", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const goal = "Erstelle einen UX-Designer. Recherchiere aktuelle UX-Best-Practices und ergänze die Referenzdatei.";
      const plan = { name: "ux-designer", intent: "Review mobile forms for accessibility.",
        capabilities: ["Check that each input has a visible label", "Suggest clear fixes for validation errors"],
        scenarios: ["When a field has only a placeholder, suggest a visible label."],
        instructions: "Explain each finding with an example and cite the source.", boundaries: ["Do not publish changes."] };
      const question = "Which part of the experience should I review first?";
      const audit = "The review stays focused on mobile forms and proposes specific fixes.";
      const research = { sources: [{ title:"W3C · Labeling Controls", url:"https://www.w3.org/WAI/tutorials/forms/labels/",
        finding:"Use a visible label for each form control." }] };
      const calls: string[] = [];
      const workspace = { id: "01234567-2222-4333-8444-555555555555", directory: "C:/Synthetic/authoring", draft: "draft.json" };
      let revision = 0, turns = 0, reviewed = false, saved = false;
      let finish!: () => void;
      const search = new Promise<void>(resolve => { finish = resolve; });
      const librarySkill = {name:"WritingGuide",references:["references/Style.md"]};
      const stagedRequest = "Use the attached skill WritingGuide as a reference (library.json).";
      const firstMessage = goal + "\n\n" + stagedRequest;
      const summary = {intent:plan.intent,capabilities:plan.capabilities,openQuestions:["Which forms should the skill review?"]};
      const messages = [{ role: "user", text: firstMessage }, { role: "assistant", text: "We can research accessible mobile forms." },
        { role: "user", text: "Research accessible mobile forms." }, { role: "assistant", text: question },
        { role: "user", text: "Start with mobile sign-up forms. Prepare the draft." }, { role: "assistant", text: "The skill draft is ready for review." },
        { role: "user", text: "Please correct the skill’s automatic checks. Give each step a unique name, use at most eight including retained steps, and use one pure JavaScript arrow function (input, config) => string per step. Every example must produce its exact expected output. Preserve the intended behaviour and requirements, then prepare the updated draft for review." }, { role: "assistant", text: "The automatic check is corrected." }];
      const draft = () => ({ revision, messages: [], ...(revision ? {workspace} : {}), ...(turns ? {summary} : {}),
        ...(reviewed || saved ? {plan, audit, research} : {}), ...(saved ? {folder:"C:/Skills/ux-designer"} : {}),
        ready: reviewed && !saved, costUsd: null });
      const socket = await creatorSocket(page, () => messages.slice(0, turns * 2), async message => {
        expect(message).toBe(messages[turns * 2]?.text);
        if (turns === 1) await search;
        calls.push("chat"); ++turns;
      }, message => message === "Research accessible mobile forms.");
      await page.route("**/api/org/skill-creator/chat", route => {
        if (!revision) revision = 1;
        return route.fulfill({json:{id:"creator-test",draft:draft()}});
      });
      await page.route("**/api/org/skill-creator/chat/*/summary", route => route.fulfill({json:{summary:turns ? summary : null,revision}}));
      let releaseInitialRead!: () => void;
      const initialRead = new Promise<void>(resolve => { releaseInitialRead = resolve; });
      let firstRead = true;
      await page.route("**/api/org/skill-creator", async route => {
        const q = route.request().postDataJSON();
        if (q.action === "listDrafts") return route.fulfill({status:503,json:{error:"creator_drafts_unsupported"}});
        if (q.action === "read" && firstRead) { firstRead = false; await initialRead; }
        if (q.action === "library") return route.fulfill({json:{skills:[{name:"WritingGuide",references:["references/Style.md","references/DesignAccessibilityAndResponsiveValidationGuidelines.md"]}]}});
        if (q.action === "documents") return route.fulfill({ json:{ documents:["ux-guide"] } });
        if (q.action === "attach") {
          expect(q).toEqual({action:"attach",revision,workspaceId:workspace.id,librarySkill});
          calls.push("attach"); revision++;
        }
        if (q.action === "import") {
          expect(q.workspaceId).toBe(workspace.id); calls.push("import");
          if (turns === 3) return route.fulfill({ status:422,json:{error:"validation",reason:"creator-step-invalid"} });
          expect(turns).toBe(4); revision++; reviewed = true;
        }
        if (q.action === "save") { expect(q.revision).toBe(revision); calls.push("save"); revision++; saved = true; }
        await route.fulfill({json:draft()});
      });
      await page.route("**/api/org/assistants/skill-check?*", route => route.fulfill({ json: {
        skill: plan.name, durationMs: 5, underControl: false, changedSinceControl: false,
        intent: { purpose: plan.intent, source: "derived", confirmed: false, capabilities: [], scenarios: [], nonGoals: [] },
      } }));
      const openOverview = async () => {
        if (width < 1024) await page.getByRole("button", { name: /Skill overview/ }).click();
      };
      const shot = async (name: string) => {
        const panel = name === "choose" ? page.locator(".aw-creator") : await page.getByTestId("creator-overview-sheet").isVisible() ? page.getByTestId("creator-overview-sheet") : page.getByTestId("skill-creator");
        expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
        const colors = await panel.evaluate(el => Array.from(el.querySelectorAll("h1,h2,p,summary,button:not(:disabled)"))
          .filter(e => e.getClientRects().length).map(e => {
            let b = e;
            while (b.parentElement && getComputedStyle(b).backgroundColor === "rgba(0, 0, 0, 0)") b = b.parentElement;
            return [getComputedStyle(e).color, getComputedStyle(b).backgroundColor, e.textContent || e.getAttribute("aria-label") || e.className] as const;
          }));
        for (const [f, b, t] of colors) expect(contrastRatio(f, b), `${t}: ${f} on ${b}`).toBeGreaterThanOrEqual(4.5);
        await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
      };
      await page.goto("/org/new-lead");
      const start = page.getByRole("button", { name: /Create a new skill/ });
      await expect(start).toBeVisible();
      await shot("choose");
      await start.click();
      const preopen = page.getByRole("status").filter({hasText:"Connecting to your skill conversation"});
      await expect(preopen).toBeVisible();
      const pane = (await page.getByRole("region",{name:"Claude Code conversation"}).boundingBox())!;
      const preopenBox = (await preopen.boundingBox())!;
      expect(Math.abs(preopenBox.y + preopenBox.height / 2 - (pane.y + pane.height / 2))).toBeLessThanOrEqual(2);
      const colors = await preopen.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el.parentElement!).backgroundColor]);
      expect(contrastRatio(colors[0]!, colors[1]!)).toBeGreaterThanOrEqual(4.5);
      await page.screenshot({path:info.outputPath("preopen-centered.png")});
      releaseInitialRead();
      await page.getByLabel("Message Claude").fill(goal);
      const [focusedBorder, focusedBackground, outline] = await page.locator(".creator-surface .chat-box").evaluate(el => {
        const style = getComputedStyle(el);
        return [style.borderTopColor, style.backgroundColor, getComputedStyle(el.querySelector("textarea")!).outlineStyle] as const;
      });
      const channels=focusedBorder.match(/\d+/g)!.map(Number);
      expect(Math.max(...channels)-Math.min(...channels)).toBeLessThan(30);
      expect(contrastRatio(focusedBorder,focusedBackground)).toBeGreaterThanOrEqual(3);
      expect(outline).toBe("none");
      await page.getByLabel("Message Claude").blur();
      const [border, background] = await page.locator(".creator-surface .chat-box").evaluate(el => {
        const style = getComputedStyle(el);
        return [style.borderTopColor, style.backgroundColor] as const;
      });
      expect(contrastRatio(border, background)).toBeGreaterThanOrEqual(3);
      const send = page.getByRole("button", { name: "Send" });
      await expect(page.getByTestId("creator-composer")).toBeVisible();
      await shot("intro");
      const longInput = Array.from({length:24},(_,i) => `Review step ${i+1}: explain the decision, include a concrete example, and leave the operator in control.`).join("\n");
      await page.getByLabel("Message Claude").fill(longInput);
      await expect(page.getByLabel("Message Claude")).toHaveValue(longInput);
      await expect(page.getByTestId("creator-composer")).toBeInViewport();
      expect((await page.getByLabel("Message Claude").boundingBox())!.height).toBeLessThanOrEqual(210);
      await shot("long-input");
      if (width === 390) {
        await page.evaluate(() => {
          const viewport = window.visualViewport!;
          Object.defineProperty(viewport,"height",{configurable:true,get:()=>430});
          Object.defineProperty(viewport,"offsetTop",{configurable:true,get:()=>32});
          viewport.dispatchEvent(new Event("resize"));
        });
        await expect(page.locator("html")).toHaveAttribute("data-kbd-open","");
        await expect.poll(async()=> (await page.locator(".creator-surface").boundingBox())!.y).toBeGreaterThanOrEqual(32);
        const surface=await page.locator(".creator-surface").boundingBox();
        const composerBox=await page.getByTestId("creator-composer").boundingBox();
        const bar=page.getByRole("button",{name:/Skill overview/});
        const barBox=await bar.boundingBox();
        expect(surface!.y).toBeGreaterThanOrEqual(32);
        expect(composerBox!.y+composerBox!.height).toBeLessThanOrEqual(barBox!.y+1);
        expect(barBox!.y+barBox!.height).toBeLessThanOrEqual(462);
        await shot("keyboard-composer");
        await bar.click();
        const overview=page.getByTestId("creator-overview-sheet");
        await expect(overview).toBeVisible();
        await expect.poll(async()=> {const box=await overview.boundingBox();return box!==null&&box.y>=32&&box.y+box.height<=462;}).toBe(true);
        const sheetBox=await overview.boundingBox();
        expect(sheetBox!.y).toBeGreaterThanOrEqual(32);
        expect(sheetBox!.y+sheetBox!.height).toBeLessThanOrEqual(462);
        await shot("keyboard-overview");
        await page.keyboard.press("Escape");
        await expect(overview).toHaveCount(0);
        await expect(page.getByLabel("Message Claude")).toHaveValue(longInput);
        await page.evaluate(() => {
          const viewport=window.visualViewport!;
          Reflect.deleteProperty(viewport,"height");
          Reflect.deleteProperty(viewport,"offsetTop");
          viewport.dispatchEvent(new Event("resize"));
        });
        await expect(page.locator("html")).not.toHaveAttribute("data-kbd-open","");
      }
      await page.getByLabel("Message Claude").fill(goal);
      await page.getByLabel("Message Claude").blur();
      await expect(page.getByLabel("Public research topic")).toHaveCount(0);
      const input = page.getByTestId("creator-composer");
      await expect(input).toBeInViewport();
      expect((await page.getByTestId("skill-creator").boundingBox())!.height).toBeGreaterThan(400);
      await shot("single-chat");
      await openOverview();
      await page.locator("summary").filter({hasText:"Use a Claude skill as a reference"}).click();
      await page.getByRole("button",{name:"Browse Claude skills"}).click();
      await chooseMenu(page.getByLabel("Claude skill",{exact:true}), "WritingGuide");
      const reference = page.getByRole("checkbox",{name:"Style.md"});
      expect((await reference.boundingBox())!.width).toBeLessThanOrEqual(24);
      expect((await reference.locator("..").boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(page.getByText("DesignAccessibilityAndResponsiveValidationGuidelines.md",{exact:true})).toBeVisible();
      await reference.check();
      await shot("library-picker");
      await page.getByRole("button",{name:"Attach skill for next message"}).click();
      if (width<1024) await expect(page.getByTestId("creator-overview-sheet")).toHaveCount(0);
      await expect(page.getByLabel("Message Claude")).toHaveValue(firstMessage);
      await send.click();
      await expect(page.getByText("We can research accessible mobile forms.")).toBeVisible();
      expect(socket.sent[0]).toMatchObject({type:"send",text:firstMessage});
      expect(socket.sent[0]).not.toHaveProperty("creator");
      expect(page.getByRole("button", { name:"Confirm public research" })).toHaveCount(0);
      await page.getByLabel("Message Claude").fill("Research accessible mobile forms.");
      await send.click();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      await shot("researching");
      await page.getByRole("button", { name:"Back", exact:true }).click();
      await expect(start).toBeVisible();
      await start.click();
      await expect(page.getByRole("button", { name:"Stop" })).toBeVisible();
      socket.disconnect();
      await expect(page.getByTestId("chat-disconnected")).toBeVisible();
      await expect(page.getByRole("button", { name:"Stop" })).toBeEnabled();
      await expect(page.getByTestId("chat-disconnected")).toHaveCount(0);
      expect(calls).toEqual(["attach", "chat"]);
      await shot("reconnected");
      finish();
      await expect(page.getByText(question)).toBeVisible();
      await page.getByLabel("Message Claude").fill("Start with mobile sign-up forms. Prepare the draft.");
      await page.reload(); await start.click();
      await expect(page.getByText(question)).toBeVisible();
      await expect(page.getByLabel("Message Claude")).toHaveValue("Start with mobile sign-up forms. Prepare the draft.");
      await expect(send).toBeEnabled(); await shot("reply");
      await send.click();
      await expect(page.getByText("The skill draft is ready for review.",{exact:true})).toBeVisible();
      await expect(page.getByRole("button",{name:"Save and check skill"})).toHaveCount(0);
      await shot("conversation-refined");
      await openOverview();
      await expect(page.getByText("Purpose so far",{exact:true})).toBeVisible();
      await expect(page.getByText("Which forms should the skill review?",{exact:true})).toBeVisible();
      await shot("discussion-overview");
      await page.getByRole("button",{name:"Prepare skill",exact:true}).click();
      await expect(page.getByRole("alert").filter({hasText:"The skill’s automatic checks could not be validated"})).toBeVisible();
      if(width<1024) await expect(page.getByTestId("creator-overview-sheet")).toHaveCount(0);
      await shot("automatic-check-error");
      await page.getByRole("button",{name:"Ask Claude to fix it"}).click();
      await expect(page.getByLabel("Message Claude")).toHaveValue(messages[6]!.text);
      await expect(page.getByRole("button",{name:"Ask Claude to fix it"})).toBeDisabled();
      expect(turns).toBe(3);
      await shot("automatic-check-repair");
      await send.click();
      await expect(page.getByText("The automatic check is corrected.",{exact:true})).toBeVisible();
      await openOverview();
      await page.getByRole("button",{name:"Prepare skill",exact:true}).click();
      if(width<1024) await page.getByTestId("creator-overview-sheet").getByRole("button",{name:"Close"}).click();
      if (width < 1024) {
        await expect(page.getByRole("button", { name: /Skill overview Ready for review/ })).toBeVisible();
        await shot("preview-collapsed");
      }
      await openOverview();
      const save = page.getByRole("button", { name: "Save and check skill" });
      await expect(save).toBeEnabled();
      await expect(page.getByText(plan.intent, { exact:true })).toBeVisible();
      await shot("preview");
      await page.locator(".creator-overview-row > summary").filter({hasText:"Public sources"}).click();
      await expect(page.getByRole("link", { name:/W3C/ })).toHaveAttribute("href",research.sources[0]!.url);
      await page.locator(".creator-overview-row > summary").filter({hasText:"Prompt review"}).click();
      await expect(page.getByText(audit)).toBeVisible();
      await shot("audit");
      expect(calls).toEqual(["attach", "chat", "chat", "chat", "import", "chat", "import"]);
      await save.click();
      await expect(page.getByTestId("assistant-wizard-check-result")).toBeVisible();
      expect(calls).toEqual(["attach", "chat", "chat", "chat", "import", "chat", "import", "save"]);
    });
    test("starts with confirmed learnings and explicitly activates the reviewed version on the same assistant", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const plan = { name: "weekly-brief", intent: "Turn project decisions into a weekly brief.",
        capabilities: ["Put the decision before the action list", "Show the owner of each agreed action"], scenarios: ["When a decision has no owner, indicate that it is unassigned."],
        instructions: "Use confirmed decisions only.", boundaries: ["Never publish the brief."] };
      const checks = [
        {name:"decision-first",config:{},transform:{code:"(input, config) => input.trim()",tests:[{input:" A ",expected:"A"},{input:" B ",expected:"B"}]}},
        {name:"owner-label",config:{},transform:{code:"(input, config) => input.toUpperCase()",tests:[{input:"a",expected:"A"},{input:"b",expected:"B"}]}},
      ];
      let activated = false;
      let allArchived = false;
      const longLearning = "When the report contains several unrelated decisions, give each decision a clear heading, explain the consequence in ordinary language and preserve the original agreement so the reader can review it independently.";
      const lesson = "Put the decision before the action list.";
      const ref = { line: 1, hash: "1".repeat(16) };
      const source = { assistantId: "planner", learnings: [ref] };
      const at = "2026-12-15T10:10:00.000Z";
      const session = "12345678-1234-4123-8123-123456789abc";
      const file = path.join(root, LEADWRIGHT_STATE_FILE);
      const state = JSON.parse(readFileSync(file, "utf8"));
      state.assistants.planner.observationSources = {
        claude: { mode: "sessions", sessions: [{ sessionId: session, project: root,
          history: { identity: "fixture", alias: "Architecture handover", prefix: { bytes: 0, digest: "0".repeat(64) },
            window: { mode: "all", from: null, confirmedAt: at, throughByte: 0 } } }] }, codex: { mode: "none" },
      };
      writeFileSync(file, JSON.stringify(state));
      mkdirSync(path.join(root, "planner", "observations"), { recursive: true });
      writeFileSync(path.join(root, "planner", "observations", "status.json"), JSON.stringify({ version: 1, sources: {
        claude: { lastAttemptAt: at, lastSuccessAt: at, lastReviewAt: "2026-12-15T10:00:00.000Z", pending: 2, excluded: 0, problem: null },
        codex: { lastAttemptAt: at, lastSuccessAt: null, pending: null, excluded: null, problem: "read_failed" },
      }, historicalSessions: { revision: 1, sessions: [{ client: "claude", id: session, status: "unavailable", lastAttemptAt: at }] } }));
      const auditFile = path.join(root, "planner", "audit.jsonl");
      const wake = (kind: string, data: object) => JSON.stringify({ ts: at, kind, lead_id: "planner", data }) + "\n";
      writeFileSync(auditFile, wake("wake_start_refused", { stage: "start", reason: "folder_untrusted: private path" }));
      await page.route("**/api/org/assistants/planner/communication", route => route.fulfill({ json: {
        rev: 1, enabled: true, recipients: [], people: [],
      } }));
      await page.route("**/api/org/leads/planner/skill-overview", route => route.fulfill({ json: {
        skill: activated ? plan.name : "studio", baseline: "present", capabilitiesExcerpt: false,
        intent: { purpose: activated ? plan.intent : "Track decisions for the studio team.", source: "written", confirmed: true,
          capabilities: activated ? plan.capabilities.map((text,i) => ({id:"CAP-"+(i+1),text})) : [{ id: "CAP-1", text: "Capture confirmed project decisions." }], scenarios: [], nonGoals: [] },
      } }));
      let reconciliations = 0;
      await page.route("**/api/org/leads/planner/learnings/reconcile", route => {
        reconciliations++;
        return route.fulfill({ json: { promoted: 0, pending: 0, tooLong: 0 } });
      });
      await page.route("**/api/org/leads/planner/messages", route => route.fulfill({ json: { messages: [], total: 0 } }));
      await page.route("**/api/org/leads/planner/learnings/list", route => route.fulfill({ json: {
        lines: [
          { ...ref, valid: true, folded: true, ...(activated ? {archivedBy:"weekly-brief"} : {}), text: "- 2026-12-15 [importance=3 source=operator scope=lead]: " + lesson + " → decision_log.md ADR-0001 (learning.decision-first)" },
          ...(allArchived ? [] : [{ line: 2, hash: "2".repeat(16), valid: true, folded: true, text: "- 2026-12-15: Unconfirmed preference → beat 5" }]),
          { line: 3, hash: "3".repeat(16), valid: true, folded: true, ...(allArchived ? {archivedBy:"weekly-brief"} : {}), text: "- 2026-12-15 [importance=3 source=operator scope=lead]: " + (allArchived ? longLearning : "Assign an owner to each action.") + " → decision_log.md D1234567890ABCDEF1234567890ABCDEF (learning.assign-owner)" },
        ], unfolded: 0, listHash: "0".repeat(64), remind: false,
      } }));
      const improving = width === 390 || width === 1440;
      const combined = improving; // new capability on phone and desktop; legacy compatibility on tablets
      let reviewing = false;
      let finishReview!: () => void;
      const reviewGate = new Promise<void>(resolve => { finishReview = resolve; });
      const previous = "# Studio\n\n## Capabilities\n\n- Put the decision before the action list\n- List all proposed actions\n\n## Instructions\nWrite a report.";
      let step = 0, turn = 0;
      const submitted: unknown[] = [];
      const workspace = { id:"01234567-2222-4333-8444-555555555555",directory:"C:/Synthetic/learning-authoring",draft:"draft.json" };
      const messages = [{ role: "user", text: "Draft a weekly brief." }, { role: "assistant", text: "The draft is ready for review." }];
      const draft = () => step === 0 ? { revision:0,messages:[],ready:false,costUsd:null } : {
        revision:Math.min(step,3),messages:[],workspace,source,...(combined?{creatorPrepareVersion:1}:{}),...(improving ? {base:"studio",before:previous,preview:plan.instructions} : {}),
        summary:{intent:plan.intent,capabilities:plan.capabilities,openQuestions:[]},...(step>=2 ? {plan:{...plan,steps:checks}, steps:checks, audit:"Only use confirmed decisions.", coverage:[{lines:[1],capability:1,treatment:plan.instructions,unresolved:false,incorporated:true}]} : {}),
        ready:step===2,costUsd:null,...(step>=3 ? {folder:"C:/Skills/weekly-brief"} : {}),
      };
      await creatorSocket(page, () => messages.slice(0, turn * 2), message => { submitted.push({ action:"chat",message }); turn++; });
      await page.route("**/api/org/skill-creator/chat", route => { if (!step) step=1;return route.fulfill({json:{id:"creator-test",draft:draft()}}); });
      await page.route("**/api/org/skill-creator/chat/*/summary", route=>route.fulfill({json:{summary:turn?{intent:plan.intent,capabilities:plan.capabilities,openQuestions:[]}:null,revision:Math.min(step,3),reviewing,...(reviewing?{preparePhase:"auditing"}:{})}}));
      await page.route("**/api/org/skill-creator", async route => {
        const request = route.request().postDataJSON();
        if (request.action === "listDrafts") return route.fulfill({ json: { drafts: [] } });
        if (request.action === "inspect") return route.fulfill({json:{problems:[]}});
        if (request.action === "import" && combined) {
          reviewing = true;
          await reviewGate;
          reviewing = false;
        }
        if (request.action !== "read") { submitted.push(request); step++; }
        if (request.action === "activate" || request.action === "saveAndActivate") {
          const updated = JSON.parse(readFileSync(file,"utf8"));
          updated.assistants.planner.skill = plan.name;
          updated.assistants.planner.rev++;
          writeFileSync(file,JSON.stringify(updated));
          activated = true;
        }
        await route.fulfill({json:{...draft(),...((request.action === "activate" || request.action === "saveAndActivate") ? {archivedLines:[1]} : {})}});
      });
      await page.goto("/org/assistants/planner");
      await page.getByRole("radio",{name:/^Learning(?: \(\d+ new\))?$/}).click();
      const status = page.getByTestId("assistant-observation-sources");
      await status.locator(":scope > summary").click();
      await expect(status.getByText("Last scheduled session could not start")).toBeVisible();
      await expect(status.getByText(/confirm trust for that folder/)).toBeVisible();
      await expect(status.getByText("private path")).toHaveCount(0);
      await status.getByRole("button", { name: "Show details" }).click();
      await expect(status.getByText("Last batch reviewed")).toHaveCount(2);
      await expect(status.getByText("Architecture handover · 56789abc")).toBeVisible();
      await status.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("processing-status.png"), animations: "disabled" });
      writeFileSync(auditFile, wake("wake_session_started", { unconfirmed: false }), { flag: "a" });
      await status.getByRole("button", { name: "Refresh sources" }).click();
      await expect(status.getByText("Last scheduled session started")).toBeVisible();

      await page.getByRole("radio", {name:/^Learning(?: \(\d+ new\))?$/}).click();
      await page.locator(".assistant-confirmed-detail > summary").click();
      const learningSection = page.getByTestId("assistant-learned");
      await expect(learningSection.getByTestId("assistant-learned-line-1")).toBeVisible();
      await expect(learningSection.getByTestId("assistant-learned-archive")).toHaveCount(0);
      await expect(learningSection.getByTestId("assistant-fold")).toHaveCount(0);
      const reviewed = learningSection.getByTestId("assistant-learned-folded-3");
      await expect(reviewed).toHaveText("Reviewed");
      await expect(reviewed).toHaveCSS("border-top-width", "0px");
      await expect(reviewed).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await learningSection.scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath("current-learnings.png"), animations:"disabled"});
      await learningSection.locator("details.assistant-learning-tools > summary").click();
      await page.getByRole("button", { name: "Create a skill from learnings" }).click();
      const dialog = page.getByTestId("learning-skill");
      const choice = dialog.getByRole("checkbox", { name: lesson });
      await expect(dialog.getByRole("checkbox")).toHaveCount(2);
      await expect(dialog.getByRole("checkbox", { name: "Unconfirmed preference" })).toHaveCount(0);
      await expect(choice).toBeChecked();
      await dialog.getByRole("checkbox", { name: "Assign an owner to each action." }).uncheck();
      await choice.uncheck();
      if (touch) await choice.tap();
      else { await choice.focus(); await page.keyboard.press("Space"); }
      await expect(choice).toBeChecked();
      if (improving) await chooseMenu(dialog.getByLabel("Skill"), "existing");
      await page.screenshot({ path: info.outputPath("select-learnings.png"), animations: "disabled" });
      await dialog.getByRole("button", { name: "Continue" }).click();
      expect(submitted).toEqual([]);
      const chat = page.getByTestId("skill-creator");
      await chat.getByLabel("Message Claude").fill("Draft a weekly brief.");
      await chat.getByLabel("Message Claude").blur();
      await chat.getByRole("button", { name: "Send" }).click();
      await expect(chat.getByText("The draft is ready for review.",{exact:true})).toBeVisible();
      await expect(page.getByRole("button",{name:"Save skill",exact:true})).toHaveCount(0);
      const showOverview = async () => {
        if (width < 1024) await page.getByRole("button", { name: /Skill overview/ }).click();
      };
      await showOverview();
      await page.getByRole("button",{name:"Prepare skill",exact:true}).click();
      if (combined) {
        try {
          const progress=page.getByTestId("creator-prepare-status");
          await expect(progress.getByRole("heading",{name:"Reviewing instructions",exact:true})).toBeVisible({timeout:12000});
          await expect(progress.locator('[data-state="active"]')).toContainText("Review instructions");
          await expect(progress.locator('[data-state="completed"]')).toHaveCount(2);
          await expect(progress.locator('[data-state="pending"]')).toHaveCount(1);
          const titleSize=await progress.getByRole("heading").evaluate(node=>parseFloat(getComputedStyle(node).fontSize));
          expect(titleSize).toBeGreaterThanOrEqual(18);
          await page.emulateMedia({reducedMotion:"no-preference"});
          expect(await progress.locator(".creator-prepare-spinner").first().evaluate(node=>getComputedStyle(node).animationName)).not.toBe("none");
          await page.emulateMedia({reducedMotion:"reduce"});
          expect(await progress.locator(".creator-prepare-spinner").first().evaluate(node=>getComputedStyle(node).animationName)).toBe("none");
          await expect(page.getByRole("button",{name:"Save and use skill",exact:true})).toHaveCount(0);
          await page.screenshot({path:info.outputPath("preparing-skill.png"),animations:"disabled"});
          if(width<1024){
            await page.getByTestId("creator-overview-sheet").getByRole("button",{name:"Close"}).click();
            const bar=page.getByRole("button",{name:/Skill overview Reviewing instructions/});
            await expect(bar).toBeVisible();
            await expect(bar.locator(".creator-prepare-spinner")).toBeVisible();
            await page.screenshot({path:info.outputPath("preparing-skill-closed.png"),animations:"disabled"});
            await bar.click();
            await expect(progress).toBeVisible();
          }
        } finally { finishReview(); }
      }
      const save = page.getByRole("button", { name: combined ? "Save and use skill" : "Save skill", exact: true });
      await expect(save).toBeVisible();
      await save.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("audited-skill.png"), animations: "disabled" });
      for (const name of ["decision-first","owner-label"]) {
        const check = page.locator(".creator-overview-row").filter({has:page.getByText("Automated step: "+name,{exact:true})});
        await check.locator(":scope > summary").click();
        await expect(check.getByText(/Expected:/).first()).toBeVisible();
      }
      await page.getByText("Automated step: owner-label",{exact:true}).scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath("multiple-steps.png"),animations:"disabled"});
      if (improving) {
        await page.locator(".creator-overview-row > summary").filter({hasText:"Capability changes"}).click();
        const compare = page.getByRole("region", { name:"Capability changes" });
        await compare.scrollIntoViewIfNeeded();
        await expect(compare.getByText("Show the owner of each agreed action")).toBeVisible();
        await compare.getByText(/Previous wording no longer present/).click();
        await expect(compare.getByText("List all proposed actions")).toBeVisible();
        await page.screenshot({ path: info.outputPath("capability-changes.png"), animations:"disabled" });
      }
      if (width < 1024) await page.getByTestId("creator-overview-sheet").getByRole("button", { name: "Close" }).click();
      await chat.getByRole("button", { name: "Back", exact: true }).click();
      await dialog.getByRole("checkbox", { name: "Assign an owner to each action." }).check();
      await dialog.getByRole("button", { name: "Continue" }).click();
      await expect(chat.getByText(/A previous conversation/)).toBeVisible();
      if(width<1024)await expect(page.getByRole("button",{name:/Skill overview/})).toHaveCount(0);
      await expect(page.getByRole("button",{name:"Start over"})).toBeEnabled();
      await chat.getByRole("button", { name: "Continue previous conversation" }).click();
      await showOverview();
      await save.click();
      if (!combined) await page.getByRole("button", { name: "Use skill" }).click();
      const confirm = page.getByTestId("learning-skill-confirm");
      await expect(confirm).toBeVisible();
      await page.screenshot({ path: info.outputPath("confirm-skill.png"), animations: "disabled" });
      await confirm.getByRole("button", { name: "Cancel" }).click();
      expect(submitted).toEqual([{ action: "chat", message: "Draft a weekly brief." }, { action: "import", revision: 1, workspaceId: workspace.id }, ...(!combined ? [{ action: "save", revision: 2 }] : [])]);
      await page.getByRole("button", { name: combined ? "Save and use skill" : "Use skill" }).click();
      await confirm.getByRole("button", { name: combined ? "Save and use skill" : "Use skill" }).click();
      await expect(chat).toHaveCount(0);
      await expect(page.getByText("New skill in use for the next session.")).toBeVisible();
      await page.getByRole("radio", { name: "Overview", exact: true }).click();
      await expect(page.getByTestId("assistant-job-summary").getByText(plan.intent,{exact:true})).toBeVisible();
      await page.getByRole("button", { name: "View skill", exact: true }).click();
      await expect(page.getByTestId("assistant-skill-overview").getByText(plan.intent,{exact:true})).toBeVisible();
      await page.getByRole("radio", { name:/^Learning(?: \(\d+ new\))?$/ }).click();
      await expect(learningSection.getByRole("button",{name:"Resume skill conversation"})).toHaveCount(0);
      expect(submitted.at(-1)).toEqual({ action: combined ? "saveAndActivate" : "activate", revision: combined ? 2 : 3, assistantRevision: 1 });
      await expect.poll(() => reconciliations).toBeGreaterThan(0);
      await expect(page.getByText("Checking confirmed learnings…")).toHaveCount(0);
      await expect(page.getByText("Some confirmed learnings could not be recovered.")).toHaveCount(0);
      await expect(page.getByRole("button", {name:"Retry recovery"})).toHaveCount(0);
      await expect(page.getByTestId("assistant-learned-archive")).toBeVisible();
      await expect(page.getByTestId("assistant-fold")).toHaveCount(0);
      await expect(page.getByTestId("assistant-learned-archive")).not.toHaveAttribute("open", "");
      await learningSection.evaluate(element => element.scrollIntoView({block:"center"}));
      await page.screenshot({path:info.outputPath("archive-collapsed.png"),animations:"disabled"});
      await page.getByTestId("assistant-learned-archive").locator(":scope > summary").click();
      await expect(page.getByTestId("assistant-learned-archive").getByText(lesson,{exact:true})).toBeVisible();
      await expect(page.getByTestId("assistant-learned-line-3")).toBeVisible();
      await learningSection.evaluate(element => element.scrollIntoView({block:"center"}));
      await page.screenshot({path:info.outputPath("archived-learnings.png"),animations:"disabled"});
      allArchived = true;
      await page.reload();
      const archive = page.getByTestId("assistant-learned-archive");
      await expect(archive.getByText("Archive (2)",{exact:true})).toBeVisible();
      await expect(page.getByTestId("assistant-learned-list")).toHaveCount(0);
      await expect(page.getByTestId("assistant-fold")).toHaveCount(0);
      await archive.locator(":scope > summary").click();
      await expect(archive.getByText(longLearning,{exact:true})).toBeVisible();
      await learningSection.evaluate(element => element.scrollIntoView({block:"center"}));
      await page.screenshot({path:info.outputPath("all-archived.png"),animations:"disabled"});
      await archive.locator(".assistant-source > summary").last().click();
      await expect(archive.getByText(new RegExp("^\\- 2026-12-15.*When the report contains"))).toBeVisible();

    });
  });
}
