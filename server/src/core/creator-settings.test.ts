import { afterEach,beforeEach,expect,it,vi } from "vitest";
import { mkdtempSync,rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { prepareSettings,settingsSuggestion,settingsContext,assistantSettings } from "./creator-settings.js";
import type { SettingsDeps } from "./creator-settings-sources.js";
import { makeAssistant,writeAssistants } from "../test/leadwright-state-fixture.js";
import { readLeadwrightState } from "./leadwright-state-reader.js";

const model="claude-sonnet-5-6";
const contextId=randomUUID();
const reference={name:"guide",sha256:"a".repeat(64)};
const author=()=>makeAssistant("author",{stage:"proposes",reports_to:"manager",approver:"manager",readRoots:["/private"],writeRoots:[],protectedReadRoots:[]});
let root:string,person:ReturnType<typeof author>,deps:SettingsDeps;
const flush=()=>writeAssistants(root,{author:person,manager:makeAssistant("manager",{stage:"acts",rev:8})});
const suggestion=(group:string,change:unknown)=>({kind:"setting",assistantId:"author",group,change});
const preview=(group:string,change:unknown,text="")=>prepareSettings(deps,settingsSuggestion(suggestion(group,change))!,text);
const card=async(group:string,change:unknown,text="")=>{
  const result=await preview(group,change,text);
  if(!("apply" in result))throw Error(result.message);
  return result;
};
const ok=(fields:object)=>({kind:"ok",reply:{ok:true,...fields}});
let context={contextId,revision:2,name:"Workshop",assistantIds:["manager"],brief:"PRIVATE BRIEF",references:["hidden.md"],documents:[{name:"details.md",text:"PRIVATE TEXT"}],learnings:[{decisionId:"ADR-9",assistantId:"manager",text:"PRIVATE KNOWLEDGE"}]};
const invoke=vi.fn(async(_root:unknown,args:string[],options:{input?:Record<string,any>})=>{
  const input=options.input;
  if(args[0]==="assistant"){
    const chat=input!.chat;
    if(chat.action==="modelOptions")return ok({chat:{assistantModel:model,learningModel:null}});
    if(chat.action==="contextSave"){
      expect(chat.documents).toBeUndefined();
      expect(chat.learnings).toBeUndefined();
      expect(chat.revision).toBe(context.revision);
      context={...context,assistantIds:chat.assistantIds,revision:context.revision+1};
      return ok({chat:{context}});
    }
    return ok({chat:{contexts:[context],contextDocumentsVersion:1,conversations:[]}});
  }
  if(args[0]==="skill")return ok({shared:{available:[reference],assigned:[],processOutline:[],truncated:false}});
  if(args[args.indexOf("--if-match")+1]!==String(person.rev))return {kind:"refused"};
  if(args[1].startsWith("trust")){
    expect(args.slice(-2)).toEqual(["--approver-rev","8"]);
    person[args[1]==="trust"?"trustApprovals":"trustRejections"]={manager:true};
  }else{
    const {relatedRevisions,...fields}=input!.change;
    if(relatedRevisions)expect(relatedRevisions).toEqual({manager:8});
    Object.assign(person,fields);
  }
  person.rev++;
  flush();
  return ok({changed:true,id:"author",approver:"manager",trusted:true,confirmedUnchanged:1,
    ...(args[1]==="trust"?{warning:"private CLI text must not be copied"}:{})});
});
beforeEach(()=>{
  root=mkdtempSync(path.join(os.tmpdir(),"creator-settings-"));
  person=author();flush();invoke.mockClear();
  deps={leadsRoot:root,runOperatorCli:invoke,checkContract:async()=>ok({assistantModelsVersion:1,pricedModels:[model],commands:["state trust set <id> --approver <approver> --if-match <rev>"]})} as unknown as SettingsDeps;
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));

it("accepts only the bounded settings vocabulary",()=>{
  for(const [key,change] of [
    ["__proto__",{}],["trust",{approver:"you",trusted:true}],["reporting",{reportsTo:"../x"}],
    ["context",{contextId:"wrong",assigned:true}],["status",{status:"active",run:true}],
    ["budget",{usd:-1}],["budget",{launchModel:"any"}],["roots",{scope:"read",operation:"add",path:"/a/../b"}],
    ["wake-output",{wake:{event:{type:"output_approved"}}}],["shared-skills",{name:"guide",operation:"run"}],
  ] as const)expect(settingsSuggestion(suggestion(key,change))).toBeNull();
  expect(settingsSuggestion({...suggestion("status",{status:"active"}),approved:true})).toBeNull();
});
it("refuses an older runtime before displaying a relationship card",async()=>{
  deps.checkContract=vi.fn(async()=>ok({commands:["state trust set <id> --approver <approver>"]})) as unknown as SettingsDeps["checkContract"];
  for(const [group,change] of [["trust",{approver:"manager",trusted:true}],["approver",{approver:"you"}],["reporting",{reportsTo:null}]] as const){
    expect(await preview(group,change)).toMatchObject({status:"unavailable",message:expect.stringContaining("Update Leadwright")});
  }
  expect(invoke).not.toHaveBeenCalled();
});

it("rechecks related records and verifies the exact saved settings",async()=>{
  for(const [group,change] of [
    ["trust",{approver:"manager",trusted:true}],["trust-rejections",{approver:"manager",trusted:true}],
    ["wake-output",{wake:{event:{type:"output_approved",from:"manager"}}}],["wake-output",{outputName:"Report"}],
    ["approver",{approver:"you"}],["reporting",{reportsTo:null}],["status",{status:"inactive"}],["status",{status:"active"}],
  ] as const){
    const c=await card(group,change);
    expect(c.before).not.toBe(c.after);
    if(group==="wake-output")expect(c.after).toContain("When manager assistant's output is approved");
    expect(await c.apply()).toEqual(group==="trust"?{verified:true,notice:"Approval trust is on. Only 1 previous approval was confirmed without changes."}:true);
    expect(await c.apply()).toBe(false);
  }
  expect(person.output.name).toBe("Report");
  expect(person.wake).toEqual({event:{type:"output_approved",from:"manager"}});
  expect(await preview("status",{status:"active"})).toMatchObject({status:"applied"});
  const archive=await card("status",{status:"archived"});
  expect(await archive.apply()).toBe(true);
  expect(await preview("status",{status:"active"})).toMatchObject({status:"unavailable"});
});
it("refuses a mismatched native trust receipt even after a matching file change",async()=>{
  const action=await card("trust",{approver:"manager",trusted:true});
  invoke.mockImplementationOnce(async()=>{
    person.rev++;
    person.trustApprovals={manager:true};
    flush();
    return ok({id:"author",trusted:true,approver:"other",confirmedUnchanged:1,changed:true});
  });
  expect(await action.apply()).toBe(false);
});

it("renders common schedules and preserves the exact custom expression",async()=>{
  for(const [schedule,expected] of [["0 9 * * 1","Mondays at 09:00"],["0 12 * * 1-5","Weekdays at 12:00"],
      ["*/15 * * * *","Every 15 minutes"],["0 7 * * *","Every day at 07:00"],["0 9 1 * *","Custom schedule (0 9 1 * *)"]]){
    expect((await card("wake-output",{wake:{schedule}})).after).toContain(expected);
  }
  expect((await card("wake-output",{wake:{event:{type:"task_done"}}})).after).toContain("When a task is done");
});

it("requires the exact user-provided folder, preserves other grants and omits paths from the model",async()=>{
  const grant={operation:"add",scope:"read",path:"/new"};
  for(const text of ["Please give access","Read /new/child","Read /new-folder"])expect(await preview("roots",grant,text)).toMatchObject({status:"unavailable"});
  expect(invoke).not.toHaveBeenCalled();
  expect(await (await card("roots",grant,'Read "/new" now')).apply()).toBe(true);
  expect(person.readRoots).toEqual(["/private","/new"]);
  expect(await (await card("roots",{...grant,scope:"protectedRead",path:"/company"},"Read /company")).apply()).toBe(true);
  expect(await (await card("roots",{...grant,scope:"write"},"Write /new")).apply()).toBe(true);
  expect(await (await card("roots",{...grant,operation:"remove"},"Remove /new")).apply()).toBe(true);
  expect(person.writeRoots).toEqual(["/new"]);
  const state=readLeadwrightState(root);
  if(!state.ok)throw Error("Unable to load fixture");
  const info=assistantSettings(state.state.assistants!.author);
  expect(JSON.stringify(info)).not.toContain("/private");
  expect(info).toMatchObject({readCount:2,writeCount:1,protectedReadCount:1});
});
it("projects only context metadata, pins shared skills and preserves the other context members",async()=>{
  const catalog=await settingsContext(deps);
  expect(catalog.contexts).toEqual([{contextId,name:"Workshop",assistantIds:["manager"]}]);
  expect(JSON.stringify(catalog)).not.toMatch(/PRIVATE|hidden\.md/);
  expect(catalog.sharedSkills).toEqual(["guide"]);
  expect(await (await card("context",{contextId,assigned:true})).apply()).toBe(true);
  expect(context.assistantIds).toEqual(["manager","author"]);
  expect(await (await card("context",{contextId,assigned:false})).apply()).toBe(true);
  expect(context.assistantIds).toEqual(["manager"]);
  expect(context.documents[0].text).toBe("PRIVATE TEXT");
  expect(context.learnings[0].text).toBe("PRIVATE KNOWLEDGE");
  expect(await preview("shared-skills",{name:"other",operation:"add"})).toMatchObject({status:"unavailable"});
  expect(await (await card("shared-skills",{name:"guide",operation:"add"})).apply()).toBe(true);
  expect(person.sharedSkills).toEqual([reference]);
});
it("validates both model choices and rejects unverified writes",async()=>{
  expect(await preview("budget",{usd:10})).toMatchObject({status:"unavailable"});
  expect(await preview("budget",{usd:10,launchModel:model,learningModel:"claude-opus-99-9"})).toMatchObject({status:"unavailable"});
  const change={usd:10,launchModel:model,learningModel:"assistant"};
  const first=await card("budget",change);
  expect(first.after).toContain("Sonnet 5.6");
  invoke.mockResolvedValueOnce(ok({changed:true}));
  expect(await first.apply()).toBe(false);
  expect(await (await card("budget",change)).apply()).toBe(true);
  expect(person.budget).toMatchObject({usd:10,launch_model:model,learning_model:"assistant"});
  expect(await (await card("budget",{launchModel:null,learningModel:"inherit"})).apply()).toBe(true);
  expect(person.budget).toEqual({window:"rolling-7d",usd:10,learning_model:"inherit"});
});
