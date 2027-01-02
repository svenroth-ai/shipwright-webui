import { UUID } from "../routes/org-assistant-chat-contract.js";
import { LEAD_ID_RE } from "../external/org/_helpers.js";

export type TeamRole = { roleId:string; label:string; purpose:string; approach:"reuse"|"improve"|"create"|"undecided"; assistantId?:string; childDraftId?:string; needs:string[] };
export type TeamPlan = { brief:string; roles:TeamRole[]; handoffs:{from:string;to:string;brief:string}[]; openQuestions:string[] };
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const text=(value:unknown,max:number):value is string=>typeof value==="string"&&value.trim().length>0&&value.length<=max;
const only=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).every(key=>keys.includes(key));
const temporary=/^[a-z][a-z0-9-]{0,39}$/;

/** Model output has no link or authority. Persisted plans use canonical UUIDs. */
export function creatorTeam(value:unknown,suggestion=false):TeamPlan|null {
  const validKey=(key:unknown):key is string=>typeof key==="string"&&(UUID.test(key)||suggestion&&temporary.test(key));
  if(!record(value)||!only(value,["brief","roles","handoffs","openQuestions"])||!text(value.brief,4000)||!Array.isArray(value.roles)||value.roles.length>32||
    !Array.isArray(value.handoffs)||value.handoffs.length>64||!Array.isArray(value.openQuestions)||value.openQuestions.length>16||!value.openQuestions.every(item=>text(item,500)))return null;
  const roles:TeamRole[]=[];
  const labels=new Set<string>(),ids=new Set<string>(),assistants=new Set<string>(),children=new Set<string>();
  for(const raw of value.roles){
    if(!record(raw)||!only(raw,["roleId","label","purpose","approach","assistantId","childDraftId","needs"])||!validKey(raw.roleId)||!text(raw.label,120)||!text(raw.purpose,2000)||
      !["reuse","improve","create","undecided"].includes(raw.approach as string)||!Array.isArray(raw.needs)||raw.needs.length>31||!raw.needs.every(validKey))return null;
    const approach=raw.approach as TeamRole["approach"];
    const label=raw.label.trim().toLowerCase();
    if(ids.has(raw.roleId)||labels.has(label)||new Set(raw.needs).size!==raw.needs.length)return null;
    if(raw.assistantId!==undefined&&(typeof raw.assistantId!=="string"||!LEAD_ID_RE.test(raw.assistantId)||assistants.has(raw.assistantId)))return null;
    if((approach==="reuse"||approach==="improve")&&!raw.assistantId)return null;
    if(raw.childDraftId!==undefined&&(suggestion||typeof raw.childDraftId!=="string"||!UUID.test(raw.childDraftId)||children.has(raw.childDraftId)||!["create","improve"].includes(approach)))return null;
    ids.add(raw.roleId);labels.add(label);
    if(typeof raw.assistantId==="string")assistants.add(raw.assistantId);
    if(typeof raw.childDraftId==="string")children.add(raw.childDraftId);
    roles.push({roleId:raw.roleId,label:raw.label.trim(),purpose:raw.purpose,approach,needs:raw.needs,...(typeof raw.assistantId==="string"?{assistantId:raw.assistantId}:{}),...(typeof raw.childDraftId==="string"?{childDraftId:raw.childDraftId}:{})});
  }
  const finished=new Set<string>();
  function visit(id:string,visiting:Set<string>):boolean {
    if(finished.has(id))return true;
    const role=roles.find(item=>item.roleId===id);
    if(!role||visiting.has(id))return false;
    const next=new Set(visiting).add(id);
    if(!role.needs.every(dep=>visit(dep,next)))return false;
    finished.add(id);return true;
  }
  if(!roles.every(role=>visit(role.roleId,new Set())))return null;
  const handoffs:TeamPlan["handoffs"]=[];
  const pairs=new Set<string>();
  for(const raw of value.handoffs){
    if(!record(raw)||!only(raw,["from","to","brief"])||typeof raw.from!=="string"||typeof raw.to!=="string"||!ids.has(raw.from)||!ids.has(raw.to)||raw.from===raw.to||!text(raw.brief,1000))return null;
    const pair=raw.from+"/"+raw.to;if(pairs.has(pair))return null;pairs.add(pair);
    handoffs.push({from:raw.from,to:raw.to,brief:raw.brief});
  }
  return {brief:value.brief,roles,handoffs,openQuestions:value.openQuestions};
}

export function creatorTeamStatus(value:unknown) {
  if(!record(value)||!only(value,["roles","handoffs"])||!Array.isArray(value.roles)||value.roles.length>32||!Array.isArray(value.handoffs)||value.handoffs.length>64)return null;
  const roles=[];const ids=new Set<string>();
  for(const row of value.roles){
    if(!record(row)||!only(row,["roleId","assistantId","revision","status","stage","skill","child"])||typeof row.roleId!=="string"||!UUID.test(row.roleId)||ids.has(row.roleId)||! ["unlinked","missing","active","inactive","archived"].includes(row.status as string)||! ["unlinked","reserved","started","saved","mismatch"].includes(row.child as string))return null;
    if(row.assistantId!==undefined&&(typeof row.assistantId!=="string"||!LEAD_ID_RE.test(row.assistantId)))return null;
    if(row.revision!==undefined&&(!Number.isSafeInteger(row.revision)||Number(row.revision)<0))return null;
    if(row.stage!==undefined&&! ["watches","proposes","acts"].includes(row.stage as string))return null;
    if(row.skill!==undefined&&(typeof row.skill!=="string"||row.skill.length>120))return null;
    ids.add(row.roleId);roles.push(row);
  }
  const handoffs=[];const pairs=new Set<string>();
  for(const row of value.handoffs){
    if(!record(row)||!only(row,["from","to","status"])||typeof row.from!=="string"||typeof row.to!=="string"||!ids.has(row.from)||!ids.has(row.to)||row.from===row.to||! ["unlinked","inactive","watching","denied","proposes","acts"].includes(row.status as string))return null;
    const pair=row.from+"/"+row.to;if(pairs.has(pair))return null;pairs.add(pair);handoffs.push(row);
  }
  return {roles,handoffs};
}
