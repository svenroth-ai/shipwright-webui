import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { mkdtempSync,rmSync,readFileSync,writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CreatorAdminCoordinator } from "./creator-admin-coordinator.js";
import { adminSuggestion,type AdminSuggestion } from "./creator-admin-contract.js";
import { makeAssistant,writeAssistants } from "../test/leadwright-state-fixture.js";
import type { SkillWriteRouteDeps } from "../routes/org-skill-write.js";
import type { AssistantSchedules } from "./assistant-schedules.js";

let root:string,now:number;
let people:ReturnType<typeof fixture>;
function fixture(){return {marketing:makeAssistant("marketing",{name:"Marketing Lead",communication:{enabled:true,recipients:[]},schedules:{observation:[{timezone:"Europe/Zurich",times:["08:00"],frequency:"daily"}],work:[{timezone:"Europe/Zurich",times:["11:00"],frequency:"weekly",weekdays:[3],brief:"Review progress"}]}}),content:makeAssistant("content",{name:"Creator"}),video:makeAssistant("video",{name:"Creator"})};}
const change:AdminSuggestion={kind:"communication",assistantId:"marketing",change:{enabled:true,add:["content"]}};
const before=()=>readFileSync(path.join(root,"leadwright.json"),"utf8");
function setup(){
  const run=vi.fn(async (_root,_args,options)=>{
    const request=options.input.change;people.marketing={...people.marketing,rev:people.marketing.rev+1,...("communication" in request?{communication:request.communication}:"schedules" in request?{schedules:request.schedules}:{stage:request.stage})};writeAssistants(root,people);
    return {kind:"ok",reply:{id:"marketing",ok:true}};
  });
  const deps={leadsRoot:root,honoHost:"127.0.0.1",leadwrightCheckoutRoot:undefined,operatorGuard:async (_c,next)=>next(),runOperatorCli:run} as unknown as SkillWriteRouteDeps;
  return {admin:new CreatorAdminCoordinator(deps,()=>now),run};
}
function card(result:Awaited<ReturnType<CreatorAdminCoordinator["preview"]>>){if(result.status!=="pending")throw Error(`Expected pending: ${JSON.stringify(result)}`);return result.card;}
beforeEach(()=>{root=mkdtempSync(path.join(os.tmpdir(),"lw-admin-card-"));now=100;people=fixture();writeAssistants(root,people);});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
describe("one-shot organization approval",()=>{
  it("requires an explicit same-browser card, distinguishes duplicate names and checks one-way recipient revisions",async()=>{
    const {admin,run}=setup();const original=before();
    const preview=card(await admin.preview("browser","workspace","turn",change));
    expect(preview.presentation).toMatchObject({kind:"communication",after:{recipients:["content"]},names:{content:"Creator (content)",video:"Creator (video)"}});
    expect(await admin.decide("other","workspace","turn",preview.id,true,()=>true,true)).toMatchObject({status:"stale"});
    expect(await admin.decide("browser","workspace","new-turn",preview.id,true,()=>true,true)).toMatchObject({status:"stale"});
    expect(before()).toBe(original);expect(run).not.toHaveBeenCalled();
    const first=admin.decide("browser","workspace","turn",preview.id,true,()=>true,true);
    const duplicate=await admin.decide("browser","workspace","turn",preview.id,true,()=>true,true);
    expect(duplicate).toMatchObject({status:"stale"});expect(await first).toMatchObject({status:"applied"});
    expect(run).toHaveBeenCalledTimes(1);expect(run.mock.calls[0][2].input.change).toEqual({communication:{enabled:true,recipients:["content"]},recipientRevisions:{content:1}});
    expect(JSON.parse(before()).assistants.marketing.communication.recipients).toEqual(["content"]);
    expect(JSON.parse(before()).assistants.content.communication).toBeUndefined();
  });
  it("rejects changed recipient, decline, expiry and stale turn without any persisted change",async()=>{
    const {admin,run}=setup();const first=card(await admin.preview("b","w","t1",change));
    people.content={...people.content,rev:2};writeAssistants(root,people);const prior=before();
    expect(await admin.decide("b","w","t1",first.id,true,()=>true,true)).toMatchObject({status:"stale"});
    const second=card(await admin.preview("b","w","t2",change));
    expect(await admin.decide("b","w","t2",second.id,false,()=>true,true)).toMatchObject({status:"declined"});
    expect(await admin.decide("b","w","t2",second.id,true,()=>true,true)).toMatchObject({status:"stale"});
    const createdAt=now; const third=card(await admin.preview("b","w","t3",change,createdAt));now+=600001;
    expect(await admin.preview("b","w","t3",change,createdAt)).toMatchObject({status:"stale"});
    expect(await admin.decide("b","w","t3",third.id,true,()=>true,true)).toMatchObject({status:"stale"});
    expect(run).not.toHaveBeenCalled();expect(before()).toBe(prior);
  });
  it("preserves existing recipients for incremental grants and exact removals",async()=>{
    people.marketing={...people.marketing,communication:{enabled:true,recipients:["video"]}};writeAssistants(root,people);
    const {admin,run}=setup();const preview=card(await admin.preview("b","w","add",change));
    expect(preview.presentation).toMatchObject({kind:"communication",after:{recipients:["video","content"]}});
    expect(await admin.decide("b","w","add",preview.id,true,()=>true,true)).toMatchObject({status:"applied"});
    expect(run.mock.calls[0][2].input.change.recipientRevisions).toEqual({content:1,video:1});
    const removal:AdminSuggestion={kind:"communication",assistantId:"marketing",change:{remove:["video"]}};
    const remove=card(await admin.preview("b","w","remove",removal));
    expect(await admin.decide("b","w","remove",remove.id,true,()=>true,true)).toMatchObject({status:"applied"});
    expect(JSON.parse(before()).assistants.marketing.communication.recipients).toEqual(["content"]);
  });
  it("reclaims expired capacity without reissuing earlier approvals",async()=>{
    const {admin}=setup();const created=now;
    for(let i=0;i<128;i++)card(await admin.preview("b",`w${i}`,"first",change,created));
    expect(await admin.preview("b","overflow","first",change,created)).toMatchObject({status:"unavailable"});
    now+=600001;
    expect(await admin.preview("b","w0","first",change,created)).toMatchObject({status:"stale"});
    expect(await admin.preview("b","new","second",change,now)).toMatchObject({status:"pending"});
  });
  it("changes only the requested calendar list, and keeps Watches inactive",async()=>{
    const {admin,run}=setup();const original=people.marketing.schedules;
    const added=[{timezone:"Europe/Zurich",times:["07:00"],frequency:"weekly" as const,weekdays:[1],brief:"Plan Monday"}]; const work=[...(original as AssistantSchedules).work,...added];
    const candidate:AdminSuggestion={kind:"schedules",assistantId:"marketing",change:{work:{add:added}}};
    const preview=card(await admin.preview("b","w","t",candidate));
    expect(preview.consequence).toContain("inactive while the assistant watches");
    expect(preview.presentation).toMatchObject({kind:"schedules",after:{observation:(original as {observation:unknown}).observation,work}});
    expect(await admin.decide("b","w","t",preview.id,true,()=>true,true)).toMatchObject({status:"applied"});
    expect(run).toHaveBeenCalledTimes(1);expect(JSON.parse(before()).assistants.marketing.stage).toBe("watches");
    expect(JSON.parse(before()).assistants.marketing.schedules).toEqual({observation:(original as {observation:unknown}).observation,work});
  });
  it("requires approval for stage and reports a refusal only after read-back",async()=>{
    const {admin,run}=setup();const prior=before();const stage:AdminSuggestion={kind:"stage",assistantId:"marketing",change:{stage:"acts"}};
    const failed=card(await admin.preview("b","w","first",stage));
    run.mockResolvedValueOnce({kind:"refused"} as never);
    expect(await admin.decide("b","w","first",failed.id,true,()=>true,true)).toMatchObject({status:"unavailable"});expect(before()).toBe(prior);
    const ok=card(await admin.preview("b","w","second",stage));
    expect(await admin.decide("b","w","second",ok.id,true,()=>true,true)).toMatchObject({status:"applied"});
    expect(JSON.parse(before()).assistants.marketing.stage).toBe("acts");
  });
  it("does not treat a skill review or another settings link as an activation",async()=>{
    const {admin,run}=setup();const prior=before();
    expect(await admin.preview("b","w","t",{kind:"skillReview",assistantId:"marketing"})).toMatchObject({status:"navigation",assistantId:"marketing"});
    expect(await admin.preview("b","w","t2",{kind:"openSettings",assistantId:"marketing",section:"budget"})).toMatchObject({status:"navigation",section:"budget"});
    expect(run).not.toHaveBeenCalled();expect(before()).toBe(prior);
  });
  it("edits only the selected shared document using its current revision",async()=>{
    const {admin,run}=setup();writeFileSync(path.join(root,"sharedprofile.md"),"# Shared profile\n\nOld profile\n");writeFileSync(path.join(root,"conventions.md"),"# Conventions\n\nOld conventions\n");
    const suggestion:AdminSuggestion={kind:"sharedDocument",document:"profile",change:{append:"Use clear headings."}};
    const first=card(await admin.preview("b","w","t1",suggestion));
    expect(await admin.decide("b","w","t1",first.id,true,()=>true,false)).toMatchObject({status:"unavailable"});
    const second=card(await admin.preview("b","w","t2",suggestion));
    expect(await admin.decide("b","w","t2",second.id,true,()=>true,true)).toMatchObject({status:"applied"});
    expect(readFileSync(path.join(root,"sharedprofile.md"),"utf8")).toContain("Use clear headings.");
    expect(readFileSync(path.join(root,"conventions.md"),"utf8")).not.toContain("Use clear headings.");
    expect(await admin.preview("b","w","new",suggestion)).toMatchObject({status:"applied"});expect(run).not.toHaveBeenCalled();
  });
});
it("rejects command, privilege and scope smuggling in model suggestions",()=>{
  expect(adminSuggestion({kind:"command",command:"anything"})).toBeNull();
  expect(adminSuggestion({...change,approval:true})).toBeNull();
  expect(adminSuggestion({...change,assistantId:"../outside"})).toBeNull();
  expect(adminSuggestion({...change,change:{enabled:true,add:["marketing"]}})).toBeNull();
  expect(adminSuggestion({kind:"schedules",assistantId:"marketing",change:{work:{add:[{frequency:"monthly",timezone:"Europe/Zurich",times:["07:00"],weekday:1,occurrence:1,brief:"Plan"}]}}})).not.toBeNull();
});
