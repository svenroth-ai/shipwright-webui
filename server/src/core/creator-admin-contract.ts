import { settingsSuggestion,type SettingsSuggestion } from "./creator-settings.js";
import { assistantSchedules, type AssistantSchedules } from "./assistant-schedules.js";
import { creatorTeam, type TeamPlan } from "./creator-team-contract.js";
import { LEAD_ID_RE } from "../external/org/_helpers.js";
import type { ChatSession } from "../chat/chat-session.js";

const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const only=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).every(key=>keys.includes(key));
const assistantId=(value:unknown):value is string=>typeof value==="string"&&LEAD_ID_RE.test(value);
export type CommunicationEdit={enabled?:boolean;add?:string[];remove?:string[];replace?:string[]};
export type CalendarEdit<T>={add?:T[];remove?:T[];replace?:T[]};
export type ScheduleEdit={work?:CalendarEdit<AssistantSchedules["work"][number]>;observation?:CalendarEdit<AssistantSchedules["observation"][number]>};
export type AdminSuggestion =
  | SettingsSuggestion
  | {kind:"communication";assistantId:string;change:CommunicationEdit}
  | {kind:"schedules";assistantId:string;change:ScheduleEdit}
  | {kind:"sharedDocument";document:"profile"|"conventions";change:{append:string}}
  | {kind:"skillReview";assistantId:string}
  | {kind:"stage";assistantId:string;change:{stage:"watches"|"proposes"|"acts"}}
  | {kind:"openSettings";assistantId:string;section:"role"|"communication"|"access"|"contexts"|"schedule"|"budget"|"status"|"skill"|"learning"|"process"};
export function adminSuggestion(value:unknown):AdminSuggestion|null {
  if(!record(value))return null;
  if(value.kind==="setting")return settingsSuggestion(value);
  if(value.kind==="openSettings"&&only(value,["kind","assistantId","section"])&&assistantId(value.assistantId)&&["role","communication","access","contexts","schedule","budget","status","skill","learning","process"].includes(value.section as string))return value as AdminSuggestion;
  if(value.kind==="stage"&&only(value,["kind","assistantId","change"])&&assistantId(value.assistantId)&&record(value.change)&&only(value.change,["stage"])&&["watches","proposes","acts"].includes(value.change.stage as string))return value as AdminSuggestion;
  if(value.kind==="skillReview"&&only(value,["kind","assistantId"])&&assistantId(value.assistantId))return {kind:value.kind,assistantId:value.assistantId};
  if(value.kind==="sharedDocument"&&only(value,["kind","document","change"])&&(value.document==="profile"||value.document==="conventions")&&record(value.change)&&only(value.change,["append"])&&typeof value.change.append==="string"&&value.change.append.trim().length>0&&value.change.append.length<=6000&&!value.change.append.includes("\0"))return {kind:value.kind,document:value.document,change:{append:value.change.append.trim()}};
  if(!assistantId(value.assistantId)||!record(value.change)||!only(value,["kind","assistantId","change"]))return null;
  if(value.kind==="communication"&&only(value.change,["enabled","add","remove","replace"])&&Object.keys(value.change).length){
    const change=value.change;
    if(change.enabled!==undefined&&typeof change.enabled!=="boolean")return null;
    if(change.replace!==undefined&&(change.add!==undefined||change.remove!==undefined))return null;
    for(const key of ["add","remove","replace"]){
      const ids=change[key];
      if(ids!==undefined&&(!Array.isArray(ids)||ids.length>32||!ids.every(id=>assistantId(id)&&id!==value.assistantId)||new Set(ids).size!==ids.length))return null;
    }
    if(Array.isArray(change.add)&&Array.isArray(change.remove)&&change.add.some(id=>(change.remove as string[]).includes(id)))return null;
    return {kind:value.kind,assistantId:value.assistantId,change:change as CommunicationEdit};
  }
  if(value.kind==="schedules"&&only(value.change,["work","observation"])&&Object.keys(value.change).length){
    const change:ScheduleEdit={};
    for(const group of ["work","observation"] as const){
      const edit=value.change[group];if(edit===undefined)continue;
      if(!record(edit)||!only(edit,["add","remove","replace"])||!Object.keys(edit).length||edit.replace!==undefined&&(edit.add!==undefined||edit.remove!==undefined))return null;
      const result:Record<string,unknown>={};
      for(const operation of ["add","remove","replace"]){
        if(edit[operation]===undefined)continue;
        const rows=assistantSchedules({work:group==="work"?edit[operation]:[],observation:group==="observation"?edit[operation]:[]});
        if(!rows)return null;
        result[operation]=rows[group];
      }
      Object.assign(change,{[group]:result});
    }
    return {kind:value.kind,assistantId:value.assistantId,change};
  }
  return null;
}
export type OrganizationReply={turnId:string;team?:TeamPlan;suggestion?:AdminSuggestion};
export function completedOrganizationReply(session:ChatSession):OrganizationReply|null {
  const frame=session.snapshot();
  if(frame.type!=="snapshot")return null;
  const index=frame.items.length-1-[...frame.items].reverse().findIndex(item=>item.kind==="user");
  const user=frame.items[index];
  if(!user||user.kind!=="user"||user.queued||user.truncated||user.takenBack==="hidden"||user.takenBack==="kept")return null;
  const assistant=frame.items.slice(index+1).filter(item=>item.kind==="assistant_text");
  if(!assistant.length||assistant.some(item=>!item.done||item.truncated))return null;
  const text=assistant.map(item=>item.text).join("\n");
  if(text.length>120000)return null;
  const blocks=[...text.matchAll(/```json\s*\n([\s\S]*?)\n```/gi)];
  if(blocks.length!==1)return null;
  let raw:unknown;try{raw=JSON.parse(blocks[0][1]);}catch{return null;}
  if(!record(raw)||!only(raw,["team","suggestion"]))return null;
  const team=raw.team===undefined?undefined:creatorTeam(raw.team,true);
  const suggestion=raw.suggestion===undefined?undefined:adminSuggestion(raw.suggestion);
  if(team===null||suggestion===null||(!team&&!suggestion))return null;
  return {turnId:user.id,...(team?{team}:{}),...(suggestion?{suggestion}:{})};
}
