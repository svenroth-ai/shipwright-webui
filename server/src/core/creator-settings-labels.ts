import type { LeadwrightAssistant } from "./leadwright-state-reader.js";
import { record } from "./creator-settings-contract.js";

export function assistantLabel(all:Record<string,LeadwrightAssistant>,id:string){
  const row=all[id];
  const duplicate=Object.values(all).some(other=>other!==row&&other.name.trim().toLowerCase()===row.name.trim().toLowerCase());
  return duplicate?row.name+" ("+id+")":row.name;
}

const events:Record<string,string>={
  triage_entry:"When a triage entry arrives",campaign_stopped:"When a campaign stops",
  watched_session_stopped:"When a watched session stops",task_done:"When a task is done",
  file_changed:"When a watched file or folder changes",
};
const weekdays=["Sundays","Mondays","Tuesdays","Wednesdays","Thursdays","Fridays","Saturdays"];
export function triggerLabel(value:Record<string,unknown>,label:(id:string)=>string){
  if(record(value.event)){
    if(value.event.type==="output_approved"&&typeof value.event.from==="string")
      return "When "+label(value.event.from)+"'s output is approved";
    return events[String(value.event.type)]??"Event: "+String(value.event.type);
  }
  const cron=String(value.schedule);
  const interval=/^\*\/([1-9]\d?) \* \* \* \*$/.exec(cron);
  if(interval&&60%Number(interval[1])===0)return "Every "+(interval[1]==="1"?"minute":interval[1]+" minutes");
  const clock=/^([0-5]?\d) ([01]?\d|2[0-3]) \* \* (\*|1-5|[0-6])$/.exec(cron);
  if(!clock)return "Custom schedule ("+cron+")";
  const day=clock[3]==="*"?"Every day":clock[3]==="1-5"?"Weekdays":weekdays[Number(clock[3])];
  return day+" at "+clock[2].padStart(2,"0")+":"+clock[1].padStart(2,"0");
}
export function modelLabel(value:unknown):string{
  if(value==="assistant")return "Same as assistant";
  if(value==="inherit")return "Use global setting";
  return String(value).replace(/^claude-(sonnet|haiku|opus)-(\d+)-(\d+)$/,(_,family,major,minor)=>
    family[0].toUpperCase()+family.slice(1)+" "+major+"."+minor);
}
