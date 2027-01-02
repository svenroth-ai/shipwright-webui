export type ScheduleFrequency="daily"|"weekly"|"monthly"|"quarterly";
export type ScheduleCalendar={timezone:string;times:string[];frequency:ScheduleFrequency;weekdays?:number[];day?:number;month?:number};
export type WorkCalendar=ScheduleCalendar & {brief:string;capability?:string};
export interface AssistantSchedules {observation:ScheduleCalendar[];work:WorkCalendar[]}
