import { knownModels } from "../chat/chat-known-models.js";
import type { SkillWriteRouteDeps } from "../routes/org-skill-write.js";
import { viewReply, type WorkContext } from "../routes/org-assistant-chat-contract.js";
import { settingsSnapshot } from "../routes/org-assistant-edit.js";
import { runLeadwrightOperatorCli, checkLeadwrightCliContract } from "./leadwright-cli-client.js";
import type { LeadwrightAssistant } from "./leadwright-state-reader.js";
import { sharedSkillRefs,sharedSkillView } from "./shared-skill-view.js";
import { modelId,record } from "./creator-settings-contract.js";

export type SettingsDeps=SkillWriteRouteDeps & {checkContract?:typeof checkLeadwrightCliContract};
export async function models(deps:SettingsDeps) {
  const result=await (deps.checkContract??checkLeadwrightCliContract)(deps.leadwrightCheckoutRoot,{leadsRoot:deps.leadsRoot});
  if(result.kind!=="ok"||result.reply.assistantModelsVersion!==1||!Array.isArray(result.reply.pricedModels)||
      !result.reply.pricedModels.every(modelId))return null;
  const pricedModels=[...new Set(result.reply.pricedModels)];
  return {pricedModels,models:[...new Set([...pricedModels,...knownModels().map(row=>row.model).filter(modelId)])]};
}
export async function inheritedModels(deps:SettingsDeps) {
  const result=await (deps.runOperatorCli??runLeadwrightOperatorCli)(deps.leadwrightCheckoutRoot,["assistant","chat"],{
    leadsRoot:deps.leadsRoot,input:{chat:{action:"modelOptions",assistantId:"--new"}},requiredCommandUsage:"assistant chat --stdin",
  });
  const info=result.kind==="ok"?result.reply.chat:null;
  const valid=(value:unknown)=>value===null||typeof value==="string"&&/^[a-z0-9-]{1,100}$/.test(value);
  return record(info)&&valid(info.assistantModel)&&valid(info.learningModel)?
    {assistant:info.assistantModel as string|null,learning:info.learningModel as string|null}:null;
}
export async function contexts(deps:SettingsDeps) {
  const chat={action:"list" as const};
  const result=await (deps.runOperatorCli??runLeadwrightOperatorCli)(deps.leadwrightCheckoutRoot,["assistant","chat"],{
    leadsRoot:deps.leadsRoot,input:{chat},requiredCommandUsage:"assistant chat --stdin",requiredAssistantChatVersion:1,maxOutputBytes:24*1024*1024,
  });
  return result.kind==="ok"?viewReply(result.reply.chat,chat) as {contexts:WorkContext[];contextDocumentsVersion?:1}|null:null;
}
export async function shared(deps:SettingsDeps,id?:string) {
  const result=await (deps.runOperatorCli??runLeadwrightOperatorCli)(deps.leadwrightCheckoutRoot,["skill","shared",...(id?[id]:[])],{
    leadsRoot:deps.leadsRoot,requiredCommandUsage:"skill shared [id] --stdin",requiredSharedSkillsVersion:1,
  });
  return result.kind==="ok"?sharedSkillView(result.reply.shared):null;
}

// Keep documents, paths, per-skill content, session history and environment out of model context.
export async function settingsContext(deps:SettingsDeps) {
  const [list,skills,catalogue,defaults]=await Promise.all([
    contexts(deps).catch(()=>null),shared(deps).catch(()=>null),models(deps).catch(()=>null),inheritedModels(deps).catch(()=>null),
  ]);
  return {defaults,contexts:(list?.contexts??[]).slice(0,64).map(({contextId,name,assistantIds})=>({contextId,name,assistantIds})),
    sharedSkills:(skills?.available??[]).slice(0,64).map(({name})=>name),models:catalogue?.models??[],pricedModels:catalogue?.pricedModels??[],
    incomplete:!list||list.contexts.length>64||!skills||skills.truncated||skills.available.length>64||!catalogue};
}
export function assistantSettings(row:LeadwrightAssistant) {
  const data=settingsSnapshot(row);
  if(!data)return null;
  const {readRoots,writeRoots,protectedReadRoots,skill:_skill,rev:_rev,stage:_stage,status:_status,schedules:_schedules,...fields}=data;
  const trusted=(key:string)=>record(row[key])&&row[key][data.approver]===true;
  return {...fields,reportsTo:row.reports_to,readCount:readRoots.length,writeCount:writeRoots.length,protectedReadCount:protectedReadRoots?.length??0,
    trustApprovals:trusted("trustApprovals"),trustRejections:trusted("trustRejections"),
    sharedSkills:sharedSkillRefs(row.sharedSkills??[])?.map(item=>item.name)};
}
