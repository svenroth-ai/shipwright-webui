import { prepareSettings } from "./creator-settings.js";
import { randomBytes } from "node:crypto";
import { readLeadwrightState } from "./leadwright-state-reader.js";
import { assistantSchedules, type AssistantSchedules } from "./assistant-schedules.js";
import { PRINCIPAL_LIMIT, readPrincipal, writePrincipal, type OrgDocument } from "./org-principal.js";
import { runLeadwrightOperatorCli } from "./leadwright-cli-client.js";
import type { SkillWriteRouteDeps } from "../routes/org-skill-write.js";
import { communicationContacts } from "../routes/communication-contacts.js";
import type { AdminSuggestion, CalendarEdit } from "./creator-admin-contract.js";

type CommunicationPresentation={kind:"communication";before:{enabled:boolean;recipients:string[]};after:{enabled:boolean;recipients:string[]};names:Record<string,string>};
type SchedulePresentation={kind:"schedules";before:AssistantSchedules;after:AssistantSchedules;legacyWake?:string};
type Presentation=CommunicationPresentation|SchedulePresentation|{kind:"document";addition:string}|{kind:"stage";before:string;after:string};
export type ApprovalView={id:string;target:string;action:string;before:string;after:string;consequence:string;presentation?:Presentation};
export type AdminStatus={status:"pending";card:ApprovalView}|{status:"applied"|"declined"|"stale"|"unavailable"|"applying";message:string}|{status:"navigation";assistantId:string;message:string;section?:string};
type Prepared={target:string;action:string;before:string;after:string;consequence:string;revision:string;presentation?:Presentation;apply:()=>Promise<boolean|{verified:true;notice:string}>};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const format=(value:unknown)=>JSON.stringify(value,null,2);
const id=()=>randomBytes(24).toString("base64url");
const duration=10*60*1000;
function amended<T>(current:T[],edit:CalendarEdit<T>|undefined):T[]|null{
  if(!edit)return current;
  if(edit.replace!==undefined)return edit.replace;
  if((edit.remove??[]).some(row=>!current.some(existing=>same(row,existing))))return null;
  const result=current.filter(row=>!(edit.remove??[]).some(removed=>same(removed,row)));
  for(const row of edit.add??[])if(!result.some(existing=>same(existing,row)))result.push(row);
  return result;
}
const communication=(value:unknown):{enabled:boolean;recipients:string[]}|null=>{
  if(value===undefined)return {enabled:true,recipients:[]};
  if(!value||typeof value!=="object")return null;
  const row=value as Record<string,unknown>;
  return typeof row.enabled==="boolean"&&Array.isArray(row.recipients)&&row.recipients.every(item=>typeof item==="string")?{enabled:row.enabled,recipients:row.recipients}:null;
};
export class CreatorAdminCoordinator {
  private readonly entries=new Map<string,{turnId:string;expires:number;status:AdminStatus;prepared?:Prepared;proposal:AdminSuggestion;operatorText:string}>();
  constructor(private readonly deps:SkillWriteRouteDeps,private readonly now=Date.now){}
  private async prepare(proposal:AdminSuggestion,operatorText:string):Promise<Prepared|AdminStatus>{
    const root=this.deps.leadsRoot;
    if(proposal.kind==="sharedDocument"){
      const document:OrgDocument=proposal.document;
      const current=await readPrincipal(root,document);
      const oldText=current.before+current.approved+current.after;
      const addition=proposal.change.append;
      if(oldText.includes(addition))return {status:"applied",message:"The exact requested text is already present."};
      const append=(text:string)=>text.trimEnd()+(text.trim()?"\n\n":"")+addition+"\n";
      const edit={revision:current.revision,before:current.approved?current.before:append(current.before),after:current.approved?append(current.after):current.after};
      const after=edit.before+current.approved+edit.after;
      if(Buffer.byteLength(after)>PRINCIPAL_LIMIT)return {status:"unavailable",message:"The shared document is too large for this change. Open its editor."};
      return {target:document==="profile"?"Shared profile":"Conventions",action:"Add text",before:oldText,after,consequence:"The text will be available as shared organization guidance. Existing confirmed learnings are preserved.",revision:current.revision??"missing",presentation:{kind:"document",addition},apply:async()=>{
        try{await writePrincipal(root,edit,document);}catch{/* A result can be lost after the write; verify. */}
        const fresh=await readPrincipal(root,document).catch(()=>null);
        return !!fresh&&fresh.before+fresh.approved+fresh.after===after;
      }};
    }
    const state=readLeadwrightState(root,{openSync:this.deps.openSync});
    const assistants=state.ok?state.state.assistants??{}:{};
    const visible=new Set(Object.keys(assistants).slice(0,64));
    const target=visible.has(proposal.assistantId)&&Object.hasOwn(assistants,proposal.assistantId)?assistants[proposal.assistantId]:undefined;
    if(!target||target.status==="archived")return {status:"unavailable",message:"This assistant is no longer available. Clarify the target."};
    if(proposal.kind==="skillReview")return target.skill&&target.skill!=="leadwright-observer"?{status:"navigation",assistantId:proposal.assistantId,message:`Open the whole-skill review for ${target.name}. Its active skill remains unchanged.`}:{status:"unavailable",message:"This assistant has no specialized skill available to review."};
    if(proposal.kind==="openSettings")return {status:"navigation",assistantId:proposal.assistantId,section:proposal.section,message:`Open ${proposal.section} settings for ${target.name}.`};
    if(proposal.kind==="setting")return prepareSettings(this.deps,proposal,operatorText);
    const run=this.deps.runOperatorCli??runLeadwrightOperatorCli;
    const group=proposal.kind;
    let before:unknown,after:unknown,consequence:string,related="";
    let recipientRevisions:Record<string,number>|undefined;
    let presentation:Presentation|undefined;
    if(group==="communication"){
      const current=communication(target.communication);
      if(!current)return {status:"unavailable",message:"The existing communication setting could not be verified."};
      const change=proposal.change;
      const intended=[...change.add??[],...change.remove??[],...change.replace??[]];
      if(intended.some(recipient=>!visible.has(recipient)||!Object.hasOwn(assistants,recipient)||assistants[recipient].status==="archived"))return {status:"unavailable",message:"One or more requested recipients are unavailable. Check the assistant settings."};
      if((change.remove??[]).some(recipient=>!current.recipients.includes(recipient)))return {status:"unavailable",message:"A requested removal does not match the current recipients. Ask for an updated change."};
      const nextRecipients=change.replace??[...new Set([...current.recipients.filter(recipient=>!change.remove?.includes(recipient)),...change.add??[]])];
      const enabled=change.enabled??current.enabled;
      if(!enabled&&!same(nextRecipients,current.recipients))return {status:"unavailable",message:"Disable communication and change recipients as separate settings. The existing recipients are retained while disabled."};
      before=current;after={enabled,recipients:nextRecipients};
      const recipients=[...new Set([...current.recipients,...nextRecipients])].sort();
      if(recipients.some(recipient=>!Object.hasOwn(assistants,recipient)))return {status:"unavailable",message:"An earlier recipient could not be verified. Check the communication settings before making a change."};
      recipientRevisions=Object.fromEntries(recipients.map(recipient=>[recipient,assistants[recipient].rev]));
      related=JSON.stringify(recipientRevisions);
      presentation={kind:"communication",before:current,after:after as typeof current,names: Object.fromEntries(communicationContacts(assistants,proposal.assistantId))};
      consequence="This changes who the assistant may initiate communication with. Existing stage and work permissions still apply.";
    }else if(group==="stage"){
      before=target.stage;after=proposal.change.stage;
      if(!before)return {status:"unavailable",message:"The current stage is unavailable. Review the assistant settings."};
      presentation={kind:"stage",before:String(before),after:String(after)};
      consequence="The new stage changes when this assistant may initiate work. Existing schedules, reviews, communication grants and budget still apply. Work schedules may become eligible after promotion.";
    }else{
      if(target.schedules===undefined&&"schedule" in target.wake&&(proposal.change.observation?.replace===undefined||proposal.change.work?.replace===undefined))return {status:"unavailable",message:"This assistant still uses a legacy wake schedule. Ask Claude to clarify both the observation and work schedules before changing it, or use the existing scheduler settings."};
      const current=target.schedules===undefined?{work:[],observation:[]}:assistantSchedules(target.schedules);
      if(!current)return {status:"unavailable",message:"The current schedule could not be verified. Open its existing scheduling settings."};
      before=current;
      const work=amended(current.work,proposal.change.work),observation=amended(current.observation,proposal.change.observation);
      after=work&&observation?assistantSchedules({work,observation}):undefined;
      if(!after)return {status:"unavailable",message:"The proposed schedule is invalid. Check the times and timezone."};
      presentation={kind:"schedules",before:current,after:after as AssistantSchedules,...(target.schedules===undefined&&"schedule" in target.wake?{legacyWake:target.wake.schedule}:{})};
      consequence=target.stage==="watches"?"Work schedules remain inactive while the assistant watches. Observation scheduling is separate.":"This changes future scheduled work or observation. Existing stage, budget and approval requirements apply.";
    }
    if(same(before,after))return {status:"applied",message:"The requested setting is already in effect."};
    const revision=String(target.rev)+related;
    const targetName=Object.values(assistants).filter(item=>item.name.trim().toLowerCase()===target.name.trim().toLowerCase()).length>1?`${target.name} (${proposal.assistantId})`:target.name;
    return {target:targetName,action:group==="communication"?"Change communication permissions":group==="stage"?"Change autonomy stage":"Change schedules",presentation,before:group==="schedules"&&target.schedules===undefined&&"schedule" in target.wake?format({legacyWake:target.wake.schedule,...before as object}):format(before),after:format(after),consequence,revision,apply:async()=>{
      const calendars=group==="schedules"?after as AssistantSchedules:undefined;
      try{await run(this.deps.leadwrightCheckoutRoot,["state","update",proposal.assistantId,"--group",group,"--if-match",String(target.rev)],{leadsRoot:root,...(group==="communication"?{requiredCommandUsage:"state update <id> --group communication --if-match <rev> --stdin"}:{}),
        ...(recipientRevisions?{requiredCreatorAdminVersion:1}:{}),...(calendars?{requiredAssistantSchedulesVersion:1}:{}),...(calendars&&[...calendars.work,...calendars.observation].some(item=>item.weekday!==undefined)?{requiredAssistantScheduleWeekdayVersion:1}:{}),input:{change:{[group]:after,...(recipientRevisions?{recipientRevisions}:{})}}});}catch{/* Verify actual state before reporting. */}
      const result=readLeadwrightState(root,{openSync:this.deps.openSync});
      const fresh=result.ok?result.state.assistants?.[proposal.assistantId]:undefined;
      return !!fresh&&same(group==="communication"?communication(fresh.communication):group==="stage"?fresh.stage:assistantSchedules(fresh.schedules),after);
    }};
  }
  async preview(browser:string,workspace:string,turnId:string,proposal:AdminSuggestion,createdAt=this.now(),operatorText=""):Promise<AdminStatus>{
    const key=browser+":"+workspace;
    for(const [entryKey,entry] of this.entries)if(entry.expires<=this.now()&&entry.status.status!=="applying")this.entries.delete(entryKey);
    if(createdAt+duration<=this.now())return {status:"stale",message:"This approval expired. Ask again for a new preview."};
    const current=this.entries.get(key);
    if(current?.turnId===turnId){
      if(current.status.status==="pending"&&current.expires<=this.now()){current.status={status:"stale",message:"This approval expired. Ask again for a new preview."};current.prepared=undefined;}
      return current.status;
    }
    // Keep bounded state; never evict a current pending action to silently reissue it.
    if(!current&&this.entries.size>=128)return {status:"unavailable",message:"Too many open approval requests. Ask again later."};
    const entry={turnId,expires:createdAt+duration,status:{status:"unavailable",message:"Checking the current settings…"} as AdminStatus,proposal,operatorText,prepared:undefined as Prepared|undefined};
    this.entries.set(key,entry);
    let prepared:Prepared|AdminStatus;try{prepared=await this.prepare(proposal,operatorText);}catch{prepared={status:"unavailable",message:"The current setting could not be verified. Open its settings or ask again."};}
    if(this.entries.get(key)!==entry)return {status:"stale",message:"A newer request replaced this suggestion."};
    if("revision" in prepared){const {target,action,before,after,consequence,presentation}=prepared;entry.prepared=prepared;entry.status={status:"pending",card:{id:id(),target,action,before,after,consequence,presentation}};}
    else entry.status=prepared;
    return entry.status;
  }
  ownsPending(browser:string,workspace:string,turnId:string,cardId:string):boolean{
    const entry=this.entries.get(browser+":"+workspace);
    return !!entry&&entry.turnId===turnId&&entry.status.status==="pending"&&entry.status.card.id===cardId&&entry.expires>this.now();
  }
  async decide(browser:string,workspace:string,turnId:string,cardId:string,approve:boolean,stillCurrent:()=>boolean,sharedAuthorized:boolean):Promise<AdminStatus>{
    const key=browser+":"+workspace, entry=this.entries.get(key);
    if(!entry||entry.turnId!==turnId||entry.status.status!=="pending"||entry.status.card.id!==cardId||!entry.prepared||entry.expires<=this.now()||!stillCurrent())return {status:"stale",message:"This approval is no longer current. Ask for a new preview."};
    const frozen=entry.prepared;entry.prepared=undefined;
    entry.status={status:"applying",message:"Checking and saving the approved change…"};
    if(!approve){entry.status={status:"declined",message:"Change declined. Nothing was changed."};return entry.status;}
    if(entry.proposal.kind==="sharedDocument"&&!sharedAuthorized)return entry.status={status:"unavailable",message:"The operator's shared document access could not be verified."};
    try{
      const current=await this.prepare(entry.proposal,entry.operatorText);
      if(!("revision" in current)||!stillCurrent()||this.entries.get(key)!==entry||current.revision!==frozen.revision||current.before!==frozen.before||current.after!==frozen.after||current.target!==frozen.target)return entry.status={status:"stale",message:"The setting or conversation changed. Ask for a new preview before approving."};
      const applied=await frozen.apply();
      entry.status=(applied===true||(typeof applied==="object"&&applied.verified===true))?{status:"applied",message:"Change saved and verified."+(typeof applied==="object"?" "+applied.notice:"")}:{status:"unavailable",message:"The change could not be verified. Check the current setting before attempting another change."};
      return entry.status;
    }catch{return entry.status={status:"unavailable",message:"The change could not be confirmed. Check the current setting before trying again."};}
  }
}
