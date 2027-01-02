import { isDeepStrictEqual as same } from "node:util";
import { runLeadwrightOperatorCli,checkLeadwrightCliContract } from "./leadwright-cli-client.js";
import { readLeadwrightState } from "./leadwright-state-reader.js";
import { pickTrust } from "../routes/org-approvals.js";
import { assistantLabel } from "./creator-settings-labels.js";
import { settingsChange } from "./creator-settings-changes.js";
import { contexts, shared, type SettingsDeps } from "./creator-settings-sources.js";
import { record,settingsSuggestion,unavailable,unchanged,type SettingsSuggestion,type SettingsPrepared } from "./creator-settings-contract.js";

export { settingsSuggestion,type SettingsSuggestion,type SettingsPrepared };
export { assistantSettings,settingsContext } from "./creator-settings-sources.js";

type Result=SettingsPrepared|ReturnType<typeof unavailable|typeof unchanged>;
const missing=()=>unavailable("The current target or permission could not be verified. Ask for a fresh preview.");
const toggle=(v:boolean)=>v?"Enabled":"Disabled";

export async function prepareSettings(deps:SettingsDeps,p:SettingsSuggestion,operatorText:string):Promise<Result>{
  if(!settingsSuggestion(p))return missing();
  const id=p.assistantId;
  const read=()=>{
    const current=readLeadwrightState(deps.leadsRoot,{openSync:deps.openSync});
    return current.ok?current.state.assistants??{}:{};
  };
  const all=read(),row=all[id];
  if(!Object.hasOwn(all,id)||!row||row.status==="archived")return missing();
  const target=assistantLabel(all,id);
  const run=deps.runOperatorCli??runLeadwrightOperatorCli;
  const root=deps.leadsRoot,checkout=deps.leadwrightCheckoutRoot;
  // The paired CLI added revision-aware trust and relationship checks together.
  // Older versions must not present a card or retry a write without preconditions.
  if(["reporting","approver","wake-output","trust","trust-rejections"].includes(p.group)){
    const contract=await (deps.checkContract??checkLeadwrightCliContract)(checkout,{leadsRoot:root});
    if(contract.kind!=="ok"||!Array.isArray(contract.reply.commands)||
       !contract.reply.commands.includes("state trust set <id> --approver <approver> --if-match <rev>"))
      return unavailable("Update Leadwright to check related assistants before approving this change.");
  }
  const revision=String(row.rev);
  const stateArgs=["state","update",id,"--group",p.group,"--if-match",revision];
  const verify=(fields:Record<string,unknown>)=>{
    const latest=read()[id];
    return !!latest&&latest.rev===row.rev+1&&Object.entries(fields).every(([k,v])=>same(latest[k],v));
  };
  if(p.group==="context"){
    const {contextId,assigned}=p.change;
    const list=await contexts(deps);
    const current=list?.contexts.find(item=>item.contextId===contextId);
    if(!current||list?.contextDocumentsVersion!==1)return missing();
    const {revision:version,name,brief,references,assistantIds}=current;
    if(assistantIds.includes(id)===assigned)return unchanged();
    if(assigned&&assistantIds.length>=64)return unavailable("This context is at its assistant limit.");
    const title=list.contexts.some(c=>c.contextId!==contextId&&c.name.trim().toLowerCase()===name.trim().toLowerCase())?
      name+" ("+contextId+")":name;
    const members=assigned?[...assistantIds,id]:assistantIds.filter(member=>member!==id);
    const chat={action:"contextSave",contextId,revision:version,name,brief,references,assistantIds:members};
    return {target,revision:revision+":"+contextId+":"+version,action:"Change context assignment",
      before:title+"\nAssigned: "+toggle(!assigned),after:title+"\nAssigned: "+toggle(assigned),
      consequence:"Changes access to this context, its documents and confirmed knowledge. Other members and file permissions remain unchanged.",
      apply:async()=>{
        if(read()[id]?.rev!==row.rev)return false;
        const result=await run(checkout,["assistant","chat"],{leadsRoot:root,requiredCommandUsage:"assistant chat --stdin",requiredAssistantChatVersion:1,requiredContextDocumentsVersion:1,input:{chat}});
        if(result.kind!=="ok")return false;
        const final=(await contexts(deps))?.contexts.find(item=>item.contextId===contextId);
        return !!final&&final.revision===version+1&&same([...final.assistantIds].sort(),[...members].sort())&&
          final.name===name&&final.brief===brief&&same(final.references,references)&&same(final.documents,current.documents)&&same(final.learnings,current.learnings);
      }};
  }
  if(p.group==="shared-skills"){
    const snapshot=await shared(deps,id);
    if(!snapshot||read()[id]?.rev!==row.rev)return missing();
    const {name,operation}=p.change;
    const current=snapshot.assigned.find(s=>s.name===name);
    const choices=snapshot.available.filter(s=>s.name===name);
    const next=choices[0];
    if(operation==="add"?current:!current)return missing();
    if(operation!=="remove"&&(!next||choices.length!==1))return missing();
    if(operation==="refresh"&&current?.sha256===next?.sha256)return unchanged();
    const refs=snapshot.assigned.map(({name,sha256})=>({name,sha256}));
    const sharedSkills=operation==="remove"?refs.filter(s=>s.name!==name):operation==="add"?[...refs,next!]:refs.map(s=>s.name===name?next!:s);
    if(sharedSkills.length>8)return unavailable("Remove an existing shared skill before adding another.");
    return {target,revision,action:"Change shared skill reference",before:current?name+"\nReference version: "+current.sha256:"Not assigned",
      after:operation==="remove"?"Not assigned":name+"\nReference version: "+next!.sha256,
      consequence:"Only the read-only reference changes. This does not replace or activate an owned skill.",
      apply:async()=>{
        const result=await run(checkout,stateArgs,{leadsRoot:root,requiredSharedSkillsVersion:1,input:{change:{sharedSkills}}});
        return result.kind==="ok"&&verify({sharedSkills});
      }};
  }
  if(p.group==="trust"||p.group==="trust-rejections"){
    const {approver,trusted}=p.change;
    const owner=all[approver];
    if(!Object.hasOwn(all,approver)||owner.status==="archived"||row.approver!==approver||row.stage==="watches"||!row.stage)return missing();
    const positive=p.group==="trust",field=positive?"trustApprovals":"trustRejections";
    const previous=row[field]??{};
    if(!record(previous))return missing();
    if((previous[approver]===true)===trusted)return unchanged();
    const verb=trusted?"set":"clear";
    const label=assistantLabel(all,approver);
    return {target,revision:revision+":"+owner.rev,action:positive?"Change approval trust":"Change rejection trust",
      before:label+"\n"+toggle(!trusted),after:label+"\n"+toggle(trusted),
      consequence:trusted?"While acting, this approver can "+(positive?"approve":"reject")+" outputs without your confirmation. Review the approver's track record first.":"Future decisions in this direction require human review.",
      apply:async()=>{
        const result=await run(checkout,["state",p.group,verb,id,"--approver",approver,"--if-match",revision,"--approver-rev",String(owner.rev)],
          {leadsRoot:root,requiredCommandUsage:"state "+p.group+" "+verb+" <id> --approver <approver> --if-match <rev>"});
        const latest=read()[id],map=latest?.[field]??{};
        const receipt=result.kind==="ok"?pickTrust(id,approver,trusted)(result.reply):null;
        if(!receipt?.changed||latest?.rev!==row.rev+1||!record(map)||(map[approver]===true)!==trusted)return false;
        if(positive&&trusted&&receipt.warning!==null){
          const count=receipt.confirmedUnchanged;
          return {verified:true,notice:"Approval trust is on. "+(count===0?"No":"Only "+count)+" previous "+
            (count===1?"approval was":"approvals were")+" confirmed without changes."};
        }
        return true;
      }};
  }
  const result=await settingsChange(deps,p,row,all,operatorText);
  if("status" in result)return result;
  const {action,before,after,consequence,change,relatedRevisions}=result;
  if(before===after)return unchanged();
  return {target,action,before,after,consequence,revision:revision+JSON.stringify(relatedRevisions??{}),apply:async()=>{
    const outcome=await run(checkout,stateArgs,{leadsRoot:root,input:{change:{...change,...(relatedRevisions?{relatedRevisions}:{})}},
      ...(p.group==="reporting"?{requiredCommandUsage:"state update <id> --group reporting --if-match <rev> --stdin"}:{})});
    return outcome.kind==="ok"&&verify(change);
  }};
}
