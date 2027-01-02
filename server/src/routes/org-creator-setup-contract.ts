import { creatorTeam,creatorTeamStatus } from "../core/creator-team-contract.js";
import { setupSuggestions } from "../core/setup-suggestions.js";
import { LEAD_ID_RE } from "../external/org/_helpers.js";
import { UUID } from "./org-assistant-chat-contract.js";
import { record, rev } from "./org-skill-creator-contract.js";

const fields = ["title","name","id","purpose","context","permissions","observation","outputName","approver","reportsTo","skill"] as const;
export function creatorSetup(value:unknown, allowWizard=true):Record<string,unknown> | null {
  if (!record(value)) return null;
  const result:Record<string,unknown> = {};
  for (const [key,item] of Object.entries(value)) {
    if (fields.some(field=>field===key)) {
      if (typeof item!=="string" || item.length>6000) return null;
    } else if (key==="team") {
      if(!creatorTeam(item))return null;
    } else if (key==="suggestions") {
      if (!setupSuggestions(item)) return null;
    } else if (key==="stage") {
      if (!["watches","proposes","acts"].some(stage=>stage===item)) return null;
    } else if (key==="mode") {
      if (!["assistant","watcher","skill","improve","learnings"].some(mode=>mode===item)) return null;
    } else if (key==="contextId") {
      if (typeof item!=="string" || !UUID.test(item)) return null;
    } else if (key==="contextRevision") {
      if (!rev(item)) return null;
    } else if (key==="wizard" && allowWizard) {
      if (!record(item) || Buffer.byteLength(JSON.stringify(item),"utf8")>65536) return null;
    } else return null;
    result[key]=item;
  }
  if(result.team!==undefined&&result.purpose!=="organization")return null;
  return result;
}
export type SetupRequest = {action:"listDrafts"} | {action:"setupRead";draftId:string} | {action:"setupSave";draftId:string;setupRevision:number;setup:Record<string,unknown>} | {action:"teamLink";draftId:string;setupRevision:number;roleId:string} | {action:"teamStatus";draftId:string;setupRevision:number};
export function creatorSetupRequest(raw:Record<string,unknown>,draftId:string|undefined):SetupRequest|null {
  if (raw.action==="listDrafts" && Object.keys(raw).length===1 && !draftId) return {action:"listDrafts"};
  if (!draftId || !UUID.test(draftId)) return null;
  if (raw.action==="setupRead" && Object.keys(raw).length===1) return {action:"setupRead",draftId};
  if(raw.action==="teamLink"&&Object.keys(raw).length===3&&rev(raw.setupRevision)&&typeof raw.roleId==="string"&&UUID.test(raw.roleId))return {action:"teamLink",draftId,setupRevision:raw.setupRevision,roleId:raw.roleId};
  if(raw.action==="teamStatus"&&Object.keys(raw).length===2&&rev(raw.setupRevision))return {action:"teamStatus",draftId,setupRevision:raw.setupRevision};
  const setup = creatorSetup(raw.setup);
  if (raw.action==="setupSave" && Object.keys(raw).length===3 && rev(raw.setupRevision) && setup) return {action:"setupSave",draftId,setupRevision:raw.setupRevision,setup};
  return null;
}
export function creatorSetupReply(raw:unknown,request:SetupRequest):unknown|null {
  if (!record(raw)) return null;
  if (request.action==="listDrafts") {
    if (!Array.isArray(raw.drafts) || raw.drafts.length>128) return null;
    if (raw.sourceDrafts !== undefined && raw.sourceDrafts !== true) return null;
    if(raw.creatorAdminVersion!==undefined&&raw.creatorAdminVersion!==1)return null;
    const drafts = [];
    for(const item of raw.drafts) {
      if(!record(item) || !(item.draftId===null || typeof item.draftId==="string"&&UUID.test(item.draftId)) || !rev(item.revision) || !rev(item.setupRevision) || typeof item.title!=="string" || item.title.length>120 || !(item.workspaceId===undefined || typeof item.workspaceId==="string"&&UUID.test(item.workspaceId))) return null;
      const hasSource = item.sourceAssistantId !== undefined || item.learningCount !== undefined;
      if (hasSource && (typeof item.sourceAssistantId !== "string" || !LEAD_ID_RE.test(item.sourceAssistantId) || !rev(item.learningCount) || (item.learningCount as number)>4096)) return null;
      if (item.savedSkill !== undefined && (!hasSource || typeof item.savedSkill !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(item.savedSkill))) return null;
      if (item.maintenance !== undefined && (item.maintenance !== true || !hasSource || item.learningCount !== 0)) return null;
      if((item.organization!==undefined&&item.organization!==true)||(item.hasTeam!==undefined&&(item.hasTeam!==true||item.organization!==true))||item.organization===true&&hasSource)return null;
      drafts.push({...(item.organization===true?{organization:true}:{}),...(item.hasTeam===true?{hasTeam:true}:{}),...(item.maintenance ? {maintenance:true} : {}),draftId:item.draftId,revision:item.revision,setupRevision:item.setupRevision,title:item.title,workspaceId:item.workspaceId,...(hasSource?{sourceAssistantId:item.sourceAssistantId,learningCount:item.learningCount}:{}),...(typeof item.savedSkill==="string"?{savedSkill:item.savedSkill}:{})});
    }
    return {drafts,...(raw.sourceDrafts===true?{sourceDrafts:true}:{}),...(raw.creatorAdminVersion===1?{creatorAdminVersion:1}:{})};
  }
  if(request.action==="teamStatus"){const status=creatorTeamStatus(raw.teamStatus);return status?{teamStatus:status}:null;}
  if(raw.draftId!==request.draftId || !rev(raw.setupRevision)) return null;
  const setup = raw.setup===null ? null : creatorSetup(raw.setup);
  return raw.setup===null || setup ? {draftId:raw.draftId,setupRevision:raw.setupRevision,setup} : null;
}
