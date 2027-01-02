export type ScheduleFrequency="daily"|"weekly"|"monthly"|"quarterly";
export type ScheduleCalendar={timezone:string;times:string[];frequency:ScheduleFrequency;weekdays?:number[];day?:number;weekday?:number;occurrence?:number;month?:number};
export type WorkCalendar=ScheduleCalendar & {brief:string;capability?:string};
export interface AssistantSchedules {observation:ScheduleCalendar[];work:WorkCalendar[]}

const days = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const ordinals = ["first","second","third","fourth","fifth"];

/** Describe the saved recurrence; actual starts still depend on the native scheduler and gates. */
export function scheduleDescription(row:ScheduleCalendar):string {
  const monthly = row.weekday !== undefined && row.occurrence !== undefined
    ? `${ordinals[row.occurrence-1]} ${days[row.weekday-1]}` : `day ${row.day}`;
  const recurrence = row.frequency === "daily" ? "Every day"
    : row.frequency === "weekly" ? `Every ${(row.weekdays??[]).map(day=>days[day-1]).join(", ")}`
    : row.frequency === "monthly" ? `Every month on the ${monthly}`
    : `Every quarter, ${ordinals[(row.month??1)-1]} month on the ${monthly}`;
  const monthBoundary = row.occurrence===5 ? " · skip if absent" : row.day!==undefined && row.day>28 ? " · last day in shorter months" : "";
  return `${recurrence} at ${row.times.join(", ")} (${row.timezone})${monthBoundary}`;
}
