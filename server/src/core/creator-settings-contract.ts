import { LEAD_ID_RE } from "../external/org/_helpers.js";
import { isAbsoluteFolder, wakeOf } from "../routes/org-assistant-edit.js";

type Trust = {approver:string;trusted:boolean};
type Changes = {
  reporting: {reportsTo:string|null};
  approver: {approver:string};
  trust: Trust;
  "trust-rejections": Trust;
  roots: {scope:"read"|"write"|"protectedRead";operation:"add"|"remove";path:string};
  context: {contextId:string;assigned:boolean};
  "wake-output": {wake?:Record<string,unknown>;outputName?:string};
  budget: {usd?:number|null;launchModel?:string|null;learningModel?:string};
  status: {status:"active"|"inactive"|"archived"};
  "shared-skills": {name:string;operation:"add"|"remove"|"refresh"};
};
export type SettingsSuggestion = {
  [K in keyof Changes]: {kind:"setting";assistantId:string;group:K;change:Changes[K]}
}[keyof Changes];
export type SettingsPrepared = {
  target:string;action:string;before:string;after:string;consequence:string;revision:string;
  apply:()=>Promise<boolean|{verified:true;notice:string}>;
};
export const unavailable=(message:string)=>({status:"unavailable" as const,message});
export const unchanged=()=>({status:"applied" as const,message:"The requested setting is already in effect."});
export const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const only=(v:Record<string,unknown>,...keys:string[])=>Object.keys(v).length>0&&Object.keys(v).every(k=>keys.includes(k));
const id=(v:unknown)=>typeof v==="string"&&LEAD_ID_RE.test(v);
const trust=(c:Record<string,unknown>)=>only(c,"approver","trusted")&&id(c.approver)&&c.approver!=="you"&&typeof c.trusted==="boolean";
export const modelId=(v:unknown):v is string=>typeof v==="string"&&/^claude-(?:sonnet|opus|haiku)-[0-9]{1,2}-[0-9]{1,2}$/.test(v);
const line=(v:unknown)=>typeof v==="string"&&v.length>0&&v.length<=200&&v===v.trim()&&!/[\p{Cc}\p{Cf}]/u.test(v);
const checks:Record<keyof Changes,(c:Record<string,unknown>)=>boolean>={
  reporting:c=>only(c,"reportsTo")&&(c.reportsTo===null||id(c.reportsTo)),
  approver:c=>only(c,"approver")&&(c.approver==="you"||id(c.approver)),
  trust,"trust-rejections":trust,
  roots:c=>only(c,"scope","operation","path")&&["read","write","protectedRead"].includes(c.scope as string)&&
    (c.operation==="add"||c.operation==="remove")&&isAbsoluteFolder(c.path)&&c.path===c.path.trim()&&
    !/[\p{Cf}*?]/u.test(c.path)&&!c.path.split(/[\\/]/).includes("."),
  context:c=>only(c,"contextId","assigned")&&typeof c.contextId==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(c.contextId)&&typeof c.assigned==="boolean",
  "wake-output":c=>only(c,"wake","outputName")&&(!("wake" in c)||!!wakeOf(c.wake))&&(!("outputName" in c)||line(c.outputName)),
  budget:c=>only(c,"usd","launchModel","learningModel")&&
    (!("usd" in c)||c.usd===null||typeof c.usd==="number"&&c.usd>=0&&c.usd<=1e9)&&
    (!("launchModel" in c)||c.launchModel===null||modelId(c.launchModel))&&
    (!("learningModel" in c)||c.learningModel==="inherit"||c.learningModel==="assistant"||modelId(c.learningModel)),
  status:c=>only(c,"status")&&["active","inactive","archived"].includes(c.status as string),
  "shared-skills":c=>only(c,"name","operation")&&line(c.name)&&["add","remove","refresh"].includes(c.operation as string),
};
export function settingsSuggestion(value:unknown):SettingsSuggestion|null {
  if(!record(value)||!only(value,"kind","assistantId","group","change")||value.kind!=="setting"||!id(value.assistantId)||
    !record(value.change)||typeof value.group!=="string"||!Object.hasOwn(checks,value.group)||
    !checks[value.group as keyof Changes](value.change))return null;
  return value as SettingsSuggestion;
}
