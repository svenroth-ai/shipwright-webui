import { assistantLabel,triggerLabel,modelLabel } from "./creator-settings-labels.js";
import { isDeepStrictEqual as sameBudget } from "node:util";
import { buildChange, settingsSnapshot } from "../routes/org-assistant-edit.js";
import type { LeadwrightAssistant as Assistant } from "./leadwright-state-reader.js";
import { record, unavailable, type SettingsSuggestion } from "./creator-settings-contract.js";
import { inheritedModels, models, type SettingsDeps } from "./creator-settings-sources.js";

type Patch={action:string;consequence:string;before:string;after:string;change:Record<string,unknown>;relatedRevisions?:Record<string,number>};
const invalid=()=>unavailable("Check the requested value and the current assistant settings.");
const list=(rows:string[])=>rows.join("\n")||"None";
function literal(text:string,path:string){
  // A model may not shorten a path to its parent or invent a folder from context.
  const token=path.replace(/[.*+?^$()|[\]\\]/g,"\\$&");
  return new RegExp("(^|[\\s\"'"+String.fromCharCode(96)+"])"+token+"(?=$|[\\r\\n\"'"+String.fromCharCode(96)+"]|[.,;!?]$)","u").test(text);
}
const describeBudget=(b:Record<string,unknown>)=>[
  "Rolling 7 days: "+(b.usd==null?"Uncapped":"USD "+b.usd),
  "Assistant: "+modelLabel(b.launch_model??(b.learning_model===undefined?"Existing default":"Inherit")),
  "Learning: "+modelLabel(b.learning_model??"Legacy settings"),
].join("\n");

export async function settingsChange(deps:SettingsDeps, p:SettingsSuggestion, row:Assistant,
  assistants:Record<string,Assistant>,text:string):Promise<Patch|ReturnType<typeof unavailable>> {
  const snapshot=settingsSnapshot(row);
  if(!snapshot)return invalid();
  const pins:Record<string,number>={};
  function contact(id:string|null) {
    if(id===null||id==="you")return true;
    if(id===p.assistantId||!Object.hasOwn(assistants,id)||assistants[id].status==="archived")return false;
    pins[id]=assistants[id].rev;
    return true;
  }
  const label=(id:string|null)=>id===null?"Nobody":id==="you"?"You":assistantLabel(assistants,id);
  const patch=(action:string,consequence:string,before:string,after:string,input:Record<string,unknown>)=>{
    if(p.group==="context"||p.group==="trust"||p.group==="trust-rejections"||p.group==="shared-skills")return invalid();
    const built=buildChange(p.group,input,row);
    return built.ok?{action,consequence,before,after,change:built.change,...(Object.keys(pins).length?{relatedRevisions:pins}:{})}:invalid();
  };
  switch(p.group){
    case "reporting":
      if(!contact(row.reports_to)||!contact(p.change.reportsTo))return invalid();
      return patch("Change reporting line","Changing the manager returns approval to you, clears both trust choices and ends pending approvals from the previous approver.",
        label(row.reports_to),label(p.change.reportsTo),p.change);
    case "approver":
      if(snapshot.stage==="watches"||!contact(snapshot.approver)||!contact(p.change.approver))return invalid();
      return patch("Change output approver","Pending approvals and trust for the previous approver end.",
        label(snapshot.approver),label(p.change.approver),p.change);
    case "status":
      return patch("Change assistant status",p.change.status==="archived"?"Archive this assistant and stop future starts. Its record becomes read-only until restored.":
        p.change.status==="active"?"Configured schedules and triggers become eligible again.":"Pause new starts. Existing work can finish.",row.status,p.change.status,p.change);
    case "roots":{
      const {scope,operation,path}=p.change;
      if(!literal(text,path))return unavailable("Enter the exact absolute folder path in quotes in your message.");
      const add=operation==="add";
      const reads=snapshot.readRoots,writes=snapshot.writeRoots,protectedReads=snapshot.protectedReadRoots??[];
      const current=scope==="write"?writes:scope==="protectedRead"?protectedReads:reads;
      const next=add?[...new Set([...current,path])]:current.filter(v=>v!==path);
      if(!add&&!current.includes(path))return invalid();
      if(!add&&scope==="read"&&protectedReads.includes(path))return unavailable("Remove the protected read permission for this folder explicitly.");
      const input={readRoots:scope==="write"?reads:scope==="read"?next:add?[...new Set([...reads,path])]:reads.filter(v=>v!==path),
        writeRoots:scope==="write"?next:writes,protectedReadRoots:scope==="protectedRead"?next:protectedReads};
      return patch(scope==="protectedRead"?"Change protected read access":scope==="read"?"Change read access":"Change write access",
        scope==="protectedRead"?"This also changes read access to this protected folder. Other folders stay unchanged.":"This changes the assistant's file permissions. Other folders stay unchanged.",
        list(current),list(next),input);
    }
    case "wake-output":{
      const wake=p.change.wake??row.wake;
      const describe=(value:Record<string,unknown>)=>triggerLabel(value,label);
      for(const value of [row.wake as Record<string,unknown>,wake as Record<string,unknown>]){
        if(record(value.event)&&typeof value.event.from==="string"&&!contact(value.event.from))return invalid();
      }
      const input={wake,outputName:p.change.outputName??snapshot.output};
      if(snapshot.schedules&&p.change.wake&&"schedule" in p.change.wake)return unavailable("Use the separate observation and work schedules for timed starts.");
      return patch("Change trigger or delivery","Changes future triggers or the output name. Separate schedules remain unchanged.",
        describe(row.wake as Record<string,unknown>)+"\nOutput: "+snapshot.output,describe(wake as Record<string,unknown>)+"\nOutput: "+input.outputName,input);
    }
    case "budget":{
      if(!record(row.budget))return invalid();
      const input={usd:snapshot.budgetUsd,...p.change};
      if ("launchModel" in p.change && snapshot.learningModel===undefined && !("learningModel" in p.change))
        return unavailable("Choose a learning model or explicitly use the assistant model when changing legacy model settings.");
      const result=patch("Change models or budget","Both models share one rolling budget. Changing it does not reset spending.",describeBudget(row.budget),"",input);
      if("status" in result||!record(result.change.budget))return invalid();
      const budget=result.change.budget;
      if(sameBudget(row.budget,budget))return {...result,after:result.before};
      const catalogue=await models(deps);
      if(!catalogue)return unavailable("The current model catalogue could not be verified.");
      const capped=typeof budget.usd==="number"&&budget.usd>0;
      const supported=capped?catalogue.pricedModels:catalogue.models;
      for(const model of [budget.launch_model,budget.learning_model]){
        if(model!==undefined&&model!=="inherit"&&model!=="assistant"&&!supported.includes(String(model)))
          return unavailable("Choose a supported model with verified pricing for a capped assistant.");
      }
      const inherited=budget.learning_model==="inherit"||(!budget.launch_model&&budget.learning_model!==undefined);
      const defaults=inherited?await inheritedModels(deps):null;
      if(inherited&&!defaults)return unavailable("Check the current inherited model settings before changing this budget.");
      const work=budget.launch_model??defaults?.assistant;
      const learn=budget.learning_model==="inherit"?defaults?.learning??work:
        budget.learning_model==="assistant"||budget.learning_model===undefined?work:budget.learning_model;
      if(capped&&(!catalogue.pricedModels.includes(String(work))||!catalogue.pricedModels.includes(String(learn))))
        return unavailable("Choose a priced model version for work and learning before setting a positive budget.");
      return {...result,after:describeBudget(budget)+(inherited?"\nCurrent defaults: "+modelLabel(defaults?.assistant??"native")+" / "+modelLabel(defaults?.learning??"same as assistant"):"")};
    }
    default:return invalid();
  }
}
