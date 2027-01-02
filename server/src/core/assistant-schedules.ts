export type ScheduleFrequency="daily"|"weekly"|"monthly"|"quarterly";
export type ScheduleCalendar={timezone:string;times:string[];frequency:ScheduleFrequency;weekdays?:number[];day?:number;weekday?:number;occurrence?:number;month?:number};
export type WorkCalendar=ScheduleCalendar & {brief:string;capability?:string};
export interface AssistantSchedules {observation:ScheduleCalendar[];work:WorkCalendar[]}

const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const integer=(value:unknown,low:number,high:number):value is number=>typeof value==="number"&&Number.isInteger(value)&&value>=low&&value<=high;
const unique=(values:unknown[])=>new Set(values).size===values.length;
function timezoneOk(value:unknown):value is string {
  if(typeof value!=="string"||value.length>80||!/^[A-Za-z][A-Za-z_0-9+-]*(?:\/[A-Za-z_0-9+-]+)*$/.test(value))return false;
  try {new Intl.DateTimeFormat("en",{timeZone:value});return true;}catch{return false;}
}
function calendar(value:unknown,work:boolean):ScheduleCalendar|WorkCalendar|undefined {
  if(!record(value)||!timezoneOk(value.timezone)||!Array.isArray(value.times)||value.times.length<1||value.times.length>24||!unique(value.times)||!value.times.every(time=>typeof time==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)))return;
  const frequency=value.frequency;
  if(frequency!=="daily"&&frequency!=="weekly"&&frequency!=="monthly"&&frequency!=="quarterly")return;
  const keys=["timezone","times","frequency",...(frequency==="weekly"?["weekdays"]:frequency==="monthly"?["day","weekday","occurrence"]:frequency==="quarterly"?["day","weekday","occurrence","month"]:[]),...(work?["brief","capability"]:[])];
  if(Object.keys(value).some(key=>!keys.includes(key)))return;
  const row:ScheduleCalendar={timezone:value.timezone,times:value.times,frequency};
  if(frequency==="weekly"){
    if(!Array.isArray(value.weekdays)||!value.weekdays.length||value.weekdays.length>7||!unique(value.weekdays)||!value.weekdays.every(day=>integer(day,1,7)))return;
    row.weekdays=value.weekdays;
  }
  if(frequency==="monthly"||frequency==="quarterly"){
    if (value.day !== undefined) {
      if (!integer(value.day,1,31) || value.weekday !== undefined || value.occurrence !== undefined) return;
      row.day=value.day;
    } else {
      if (!integer(value.weekday,1,7) || !integer(value.occurrence,1,5)) return;
      row.weekday=value.weekday;
      row.occurrence=value.occurrence;
    }
  }
  if(frequency==="quarterly"){
    if(!integer(value.month,1,3))return;row.month=value.month;
  }
  if(!work)return row;
  if(typeof value.brief!=="string"||!value.brief.trim()||value.brief.length>600||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value.brief)||value.capability!==undefined&&(typeof value.capability!=="string"||!/^CAP-[1-9][0-9]{0,8}$/.test(value.capability)))return;
  return {...row,brief:value.brief,...(typeof value.capability==="string"?{capability:value.capability}:{})};
}
export function assistantSchedules(value:unknown):AssistantSchedules|undefined {
  if(!record(value)||Object.keys(value).length!==2||!Array.isArray(value.observation)||!Array.isArray(value.work)||value.observation.length>8||value.work.length>8)return;
  const observation=value.observation.map(row=>calendar(row,false));
  const work=value.work.map(row=>calendar(row,true));
  if(observation.some(row=>!row)||work.some(row=>!row))return;
  return {observation:observation as ScheduleCalendar[],work:work as WorkCalendar[]};
}
