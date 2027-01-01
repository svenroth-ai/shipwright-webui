import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { creatorSocket } from "../helpers/creator-socket";

const root = guardedLeadsRoot();
const draftId = "55555555-5555-4555-8555-555555555555";
const workspace = {id:"01234567-2222-4333-8444-555555555555",directory:"C:/Synthetic/authoring",draft:"draft.json"};
const sources = [
  {id:"S1",label:"SKILL.md line 7",kind:"skill",excerpt:"Keep the action and its owner together."},
  {id:"L3",label:"Decision DAAAA1234",kind:"archived",excerpt:"Show the owner of each agreed action."},
  {id:"H1",label:"Rejected decision",kind:"rejected",excerpt:"Hide the action owner."},
];
const findings = [{id:"F1",kind:"overlap",title:"Combine repeated owner guidance",recommendation:"Require each action and its owner together.",sources:["S1","L3","H1"],authority:["S1","L3"],unresolved:false}];
const review = {reviewed:sources.map(s=>s.id),findings};
const first = "Please review the whole skill and explain the recommended changes.";
const second = "Please read the saved selection and prepare only the recommendations I selected.";

for (const [width,height] of [[390,844],[820,1180],[1440,900]]) {
  test("whole-skill maintenance requires selection at "+width,{tag:["@FR-01.84"]},async({page},info)=>{
    await page.setViewportSize({width:width!,height:height!});
    await page.emulateMedia({reducedMotion:"reduce"});
    removeLeadsPath(root);
    mkdirSync(path.join(root,"planner"),{recursive:true});
    const state = JSON.parse(leadwrightStateJson({planner:{name:"Studio planner",stage:"watches"}}));
    const base = width === 1440 ? "studio-v-1111111111114111" : "studio";
    state.assistants.planner.skill = base;
    writeFileSync(path.join(root,LEADWRIGHT_STATE_FILE),JSON.stringify(state));
    let revision=0, turns=0, selected=false, prepared=false;
    const summary = {intent:"Prepare weekly actions.",capabilities:["Show each owner"],openQuestions:[],maintenance:review};
    const maintenance = () => ({sources,incomplete:false,digest:"a".repeat(64),
      ...(selected?{choice:{token:"b".repeat(64),revision:2,review,selected:["F1"]}}:{})});
    const draft = () => ({revision,messages:[],ready:prepared,costUsd:null,
      ...(revision?{base,source:{assistantId:"planner",learnings:[]},workspace,maintenance:maintenance()}:{}),
      ...(prepared?{plan:{name:"studio-v2",intent:"Prepare weekly actions.",capabilities:["Show each owner"],scenarios:["An action has an owner."],instructions:"Show each owner.",boundaries:["Never publish."]},audit:"The scope is preserved."}:{})});
    const history = [{role:"user",text:first},{role:"assistant",text:"I recommend combining the owner instructions."},
      {role:"user",text:second},{role:"assistant",text:"The selected change is ready to prepare."}];
    await creatorSocket(page,()=>history.slice(0,turns*2),message=>{expect(message).toBe(history[turns*2]?.text);turns++;});
    await page.route("**/api/org/skill-creator/chat",route=>{if(!revision) revision=1;return route.fulfill({json:{id:"creator-test",draft:draft()}});});
    await page.route("**/api/org/skill-creator/chat/*/summary",route=>route.fulfill({json:{summary:turns?summary:null,revision}}));
    await page.route("**/api/org/skill-creator",route=>{
      const q=route.request().postDataJSON();
      if(q.action==="listDrafts") return route.fulfill({json:{sourceDrafts:true,drafts:[]}});
      if(q.action==="maintenance-select"){expect(q.review).toEqual(review);expect(q.selected).toEqual(["F1"]);selected=true;revision=2;}
      if(q.action==="import"){expect(selected).toBe(true);expect(turns).toBe(2);prepared=true;revision=3;}
      return route.fulfill({json:draft()});
    });
    try {
      await page.goto("/org/assistants/planner/creator/"+draftId+"?mode=maintenance");
      const input=page.getByLabel("Message Claude");
      await expect(input).toHaveValue(first);
      await page.getByRole("button",{name:"Send",exact:true}).click();
      await expect(page.getByText("I recommend combining the owner instructions.",{exact:true})).toBeVisible();
      if(width!<1024) await page.getByRole("button",{name:/Skill overview/}).click();
      await expect(page.getByRole("heading",{name:"Whole-skill review"})).toBeVisible();
      await expect(page.getByText("studio",{exact:true})).toHaveAttribute("title",base);
      await expect(page.getByRole("button",{name:/Use selected recommendations/})).toBeDisabled();
      await expect(page.getByRole("button",{name:"Prepare skill"})).toHaveCount(0);
      await page.getByText("Sources (3)").click();
      await expect(page.getByText("Show the owner of each agreed action.")).toBeVisible();
      await page.screenshot({path:info.outputPath("maintenance-sources.png"),animations:"disabled"});
      await page.getByRole("checkbox",{name:findings[0]!.title}).check();
      await page.getByRole("button",{name:"Use selected recommendations (1)"}).click();
      await expect(input).toHaveValue(second);
      await page.getByRole("button",{name:"Send",exact:true}).click();
      await expect(page.getByText("The selected change is ready to prepare.",{exact:true})).toBeVisible();
      if(width!<1024) await page.getByRole("button",{name:/Skill overview/}).click();
      await expect(page.getByRole("button",{name:"Prepare skill"})).toBeEnabled();
      await page.screenshot({path:info.outputPath("maintenance-selected.png"),animations:"disabled"});
      await page.getByRole("button",{name:"Prepare skill"}).click();
      await expect(page.getByRole("button",{name:/Save skill/})).toBeVisible();
    } finally { removeLeadsPath(root); }
  });
}
