export type ScheduleFrequency="daily"|"weekly"|"monthly"|"quarterly";
export type ScheduleCalendar={timezone:string;times:string[];frequency:ScheduleFrequency;weekdays?:number[];day?:number;weekday?:number;occurrence?:number;month?:number};
export type WorkCalendar=ScheduleCalendar & {brief:string;capability?:string};
export interface AssistantSchedules {observation:ScheduleCalendar[];work:WorkCalendar[]}
