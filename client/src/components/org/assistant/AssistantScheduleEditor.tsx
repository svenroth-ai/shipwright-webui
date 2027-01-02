import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { assistantKeys, fetchAssistantSkillOverview, type AssistantPageView } from "../../../lib/assistantApi";
import { conflictSnapshot, editErrorText, isConflict } from "../../../lib/assistantEditApi";
import type { AssistantSchedules, ScheduleCalendar, ScheduleFrequency, WorkCalendar } from "../../../lib/assistantSchedules";
import { MenuSelect } from "../../common/MenuSelect";
import { EditDialogFrame, useSaveSettings } from "./AssistantEditDialog";

const weekdayOccurrences=["First","Second","Third","Fourth","Fifth"];
const weekdays=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const frequencies:ScheduleFrequency[]=["daily","weekly","monthly","quarterly"];
const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
const newCalendar=():ScheduleCalendar=>({frequency:"daily",timezone:zone(),times:["09:00"]});
function changeFrequency(row:ScheduleCalendar,frequency:ScheduleFrequency):ScheduleCalendar {
  const {weekdays:_,day:__,month:___,weekday:____,occurrence:_____,...common}=row;
  const monthly = row.weekday !== undefined && row.occurrence !== undefined
    ? {weekday: row.weekday, occurrence: row.occurrence} : {day: row.day ?? 1};
  return {...common,frequency,...(frequency==="weekly"?{weekdays:row.weekdays??[1,2,3,4,5]}:frequency==="monthly"?monthly:frequency==="quarterly"?{...monthly,month:row.month??1}:{})};
}
function valid(row:ScheduleCalendar):boolean {
  try{new Intl.DateTimeFormat("en",{timeZone:row.timezone});}catch{return false;}
  const monthlyValid = row.day !== undefined
    ? Number.isInteger(row.day) && row.day>=1 && row.day<=31 && row.weekday===undefined && row.occurrence===undefined
    : Number.isInteger(row.weekday) && row.weekday!>=1 && row.weekday!<=7 && Number.isInteger(row.occurrence) && row.occurrence!>=1 && row.occurrence!<=5;
  return row.times.length>0&&row.times.every(time=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))&&new Set(row.times).size===row.times.length&&
    (row.frequency!=="weekly"||!!row.weekdays?.length)&&
    (row.frequency!=="monthly"&&row.frequency!=="quarterly"||monthlyValid)&&
    (row.frequency!=="quarterly"||Number.isInteger(row.month)&&row.month!>=1&&row.month!<=3);
}
function CalendarFields({row,label,onChange,remove,children}:{row:ScheduleCalendar;label:string;onChange:(row:ScheduleCalendar)=>void;remove:()=>void;children?:React.ReactNode}) {
  const change=(patch:Partial<ScheduleCalendar>)=>onChange({...row,...patch});
  const zones=[...new Set([row.timezone,zone(),"UTC",...(Intl.supportedValuesOf?.("timeZone")??[])])];
  return <fieldset className="grid min-w-0 gap-3 rounded-md border border-[var(--color-border)] p-3">
    <legend>{label}</legend>
    <label className="grid gap-1">Repeat<MenuSelect value={row.frequency} aria-label={`${label} repeats`} onChange={frequency=>onChange(changeFrequency(row,frequency as ScheduleFrequency))}>{frequencies.map(item=><option key={item} value={item}>{item[0].toUpperCase()+item.slice(1)}</option>)}</MenuSelect></label>
    <label className="grid gap-1">Time zone<MenuSelect value={row.timezone} aria-label={`${label} time zone`} onChange={timezone=>change({timezone})}>{zones.map(item=><option key={item} value={item}>{item.replaceAll("_"," ")}</option>)}</MenuSelect></label>
    {row.frequency==="weekly"&&<div className="grid gap-1"><span>Days of the week</span><div className="flex flex-wrap gap-2">{weekdays.map((day,index)=><label key={day} className="flex items-center gap-1 min-h-11"><input type="checkbox" checked={row.weekdays?.includes(index+1)??false} onChange={event=>change({weekdays:event.target.checked?[...(row.weekdays??[]),index+1].sort():row.weekdays?.filter(value=>value!==index+1)??[]})}/>{day.slice(0,3)}</label>)}</div></div>}
    {(row.frequency==="monthly"||row.frequency==="quarterly")&&<>
      <label className="grid gap-1">Repeat on<MenuSelect aria-label={`${label} repeat on`} value={row.weekday===undefined?"date":"weekday"} onChange={kind=>{
        const {day,weekday,occurrence,...rest}=row;
        onChange(kind==="weekday"?{...rest,weekday:weekday??1,occurrence:occurrence??1}:{...rest,day:day??1});
      }}><option value="date">Day of the month</option><option value="weekday">Weekday occurrence</option></MenuSelect></label>
      {row.weekday===undefined?<label className="grid gap-1">Day of the month<input type="number" className="org-control" min={1} max={31} value={row.day??""} onChange={event=>change({day:event.target.valueAsNumber})}/><small>Shorter months use their last day.</small></label>:<>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1">Occurrence<MenuSelect aria-label={`${label} occurrence`} value={String(row.occurrence??1)} onChange={occurrence=>change({occurrence:Number(occurrence)})}>{weekdayOccurrences.map((name,index)=><option key={name} value={String(index+1)}>{name}</option>)}</MenuSelect></label>
          <label className="grid gap-1">Weekday<MenuSelect aria-label={`${label} weekday`} value={String(row.weekday)} onChange={weekday=>change({weekday:Number(weekday)})}>{weekdays.map((day,index)=><option key={day} value={String(index+1)}>{day}</option>)}</MenuSelect></label>
        </div>
        {row.occurrence===5&&<small>Months without a fifth matching weekday are skipped.</small>}
      </>}
    </>}
    {row.frequency==="quarterly"&&<label className="grid gap-1">Month in each quarter<MenuSelect value={String(row.month??1)} onChange={month=>change({month:Number(month)})}>{[1,2,3].map(month=><option key={month} value={String(month)}>{month===1?"First":month===2?"Second":"Third"}</option>)}</MenuSelect></label>}
    <div className="grid gap-2"><span>Times</span>{row.times.map((time,index)=><div className="flex gap-2" key={index}><input aria-label={`${label} time ${index+1}`} type="time" className="org-control min-w-0 flex-1" value={time} onChange={event=>change({times:row.times.map((old,i)=>i===index?event.target.value:old)})}/><button type="button" className="btn-outline" aria-label={`Remove ${label} time ${index+1}`} disabled={row.times.length<=1} onClick={()=>change({times:row.times.filter((_,i)=>i!==index)})}>Remove</button></div>)}<button type="button" className="btn-outline justify-self-start" disabled={row.times.length>=24} onClick={()=>change({times:[...row.times,""]})}>Add time</button></div>
    {children}
    <button type="button" className="btn-outline justify-self-start" onClick={remove}>Remove {label.toLowerCase()}</button>
  </fieldset>;
}

export function AssistantScheduleEditor({view,onClose}:{view:AssistantPageView;onClose:()=>void}) {
  const [revision,setRevision]=useState(view.rev);
  const [draft,setDraft]=useState<AssistantSchedules>(view.schedules??{observation:[],work:[]});
  const [replaceLegacy,setReplaceLegacy]=useState(!view.wake.schedule||!!view.schedules);
  const save=useSaveSettings(view.id);
  const overview=useQuery({queryKey:[...assistantKeys.overview(view.id),view.skill],queryFn:({signal})=>fetchAssistantSkillOverview(view.id,view.skill,signal),retry:false,refetchOnWindowFocus:false});
  const capabilities=overview.data?.skill===view.skill?overview.data.intent.capabilities:[];
  const correct=draft.observation.every(valid)&&draft.work.every(row=>valid(row)&&!!row.brief.trim()&&row.brief.length<=600&&(!row.capability||capabilities.some(cap=>cap.id===row.capability)));
  const conflict=conflictSnapshot(save.error);
  const changed=JSON.stringify(view.schedules)!==JSON.stringify(draft);
  const submit=()=>save.mutate({group:"schedules",rev:revision,change:{schedules:draft}},{onSuccess:onClose});
  return <EditDialogFrame title="Observation and work schedules" testId="assistant-schedules-dialog" fit fullSheet onClose={()=>{if(!save.isPending)onClose();}} footer={<><button type="button" className="btn-outline" disabled={save.isPending} onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!correct||!changed||!replaceLegacy||save.isPending||isConflict(save.error)} onClick={submit}>{save.isPending?"Saving…":"Save schedules"}</button></>}>
    {view.wake.schedule&&!view.schedules&&<label className="flex items-start gap-2"><input type="checkbox" checked={replaceLegacy} onChange={event=>setReplaceLegacy(event.target.checked)}/><span>Replace the existing timing with these separate schedules. Existing event triggers and delivery settings are kept.</span></label>}
    <div className="grid gap-3" inert={save.isPending}>
      <section className="grid gap-2"><h3>Observation</h3><p className="org-meta">Review new observations and learnings at these times.</p>{draft.observation.map((row,index)=><CalendarFields key={index} label={`Observation ${index+1}`} row={row} onChange={next=>setDraft(current=>({...current,observation:current.observation.map((value,i)=>i===index?next:value)}))} remove={()=>setDraft(current=>({...current,observation:current.observation.filter((_,i)=>i!==index)}))}/>)}<button type="button" className="btn-outline justify-self-start" disabled={draft.observation.length>=8} onClick={()=>setDraft(current=>({...current,observation:[...current.observation,newCalendar()]}))}>Add observation schedule</button></section>
      <section className="grid gap-2"><h3>Work</h3><p className="org-meta">{view.stage==="watches"?"Work schedules can be prepared now. They start only after you promote this assistant to Proposes or Acts, at its next scheduled time.":"Start the specified work at these times, subject to access, budget and approvals."}</p>{draft.work.map((row,index)=><CalendarFields key={index} label={`Work ${index+1}`} row={row} onChange={next=>setDraft(current=>({...current,work:current.work.map((value,i)=>i===index?{...next,brief:value.brief,...(value.capability?{capability:value.capability}:{})}:value)}))} remove={()=>setDraft(current=>({...current,work:current.work.filter((_,i)=>i!==index)}))}>
        <label className="grid gap-1">Work brief<textarea className="org-control" rows={2} maxLength={600} value={row.brief} onChange={event=>{const brief=event.target.value.replace(/[\r\n]+/g," ");setDraft(current=>({...current,work:current.work.map((value,i)=>i===index?{...value,brief}:value)}));}}/></label>
        <label className="grid gap-1">Capability (optional)<MenuSelect value={row.capability??""} onChange={id=>setDraft(current=>({...current,work:current.work.map((value,i)=>{if(i!==index)return value;const {capability:_,...rest}=value;return id?{...rest,capability:id}:rest;})}))}><option value="">Use the work brief</option>{row.capability&&!capabilities.some(cap=>cap.id===row.capability)&&<option value={row.capability} disabled>Previous capability unavailable</option>}{capabilities.filter(cap=>/^CAP-[1-9][0-9]*$/.test(cap.id)).map(cap=><option key={cap.id} value={cap.id}>{cap.text}</option>)}</MenuSelect></label>
      </CalendarFields>)}<button type="button" className="btn-outline justify-self-start" disabled={draft.work.length>=8} onClick={()=>setDraft(current=>({...current,work:[...current.work,{...newCalendar(),brief:""} as WorkCalendar]}))}>Add work schedule</button></section>
    </div>
    {save.isError&&<div role="alert"><p>{editErrorText(save.error)}</p>{isConflict(save.error)&&conflict&&<button type="button" className="btn-outline" onClick={()=>{setRevision(conflict.rev);setDraft(conflict.schedules??{observation:[],work:[]});setReplaceLegacy(!conflict.wakeSchedule||!!conflict.schedules);save.reset();}}>Load current schedules</button>}</div>}
  </EditDialogFrame>;
}
