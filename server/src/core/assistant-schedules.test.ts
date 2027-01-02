import { describe, expect, it } from "vitest";
import { assistantSchedules } from "./assistant-schedules.js";
const observation={frequency:"weekly",timezone:"Europe/Zurich",times:["09:00","13:30"],weekdays:[1,5]};
const work={frequency:"quarterly",timezone:"UTC",times:["10:00"],day:31,month:3,brief:"Review quarterly results",capability:"CAP-2"};
describe("assistant schedules",()=>{
  it("retains distinct schedules and exact timezone, times and capability",()=>{
    expect(assistantSchedules({observation:[observation],work:[work]})).toEqual({observation:[observation],work:[work]});
    expect(assistantSchedules({observation:[],work:[]})).toEqual({observation:[],work:[]});
  });
  it.each([{...observation,times:["09:00","09:00"]},{...observation,timezone:"invalid-zone"},{...observation,weekdays:[0]},{...observation,day:3},{...observation,times:[]}])("rejects invalid calendar fields %j",row=>expect(assistantSchedules({observation:[row],work:[work]})).toBeUndefined());
  it("rejects extra fields, mixed frequencies and invalid work briefs",()=>{
    expect(assistantSchedules({observation:[observation],work:[{...work,brief:""}]})).toBeUndefined();
    expect(assistantSchedules({observation:[observation],work:[{...work,month:4}]})).toBeUndefined();
    expect(assistantSchedules({observation:[observation],work:[work],event:"task_done"})).toBeUndefined();
  });
  it("supports nth weekdays, refuses mixed alternatives, and preserves calendar dates",()=>{
    const monthly={frequency:"monthly",timezone:"Europe/Zurich",times:["09:00"],weekday:1,occurrence:1};
    const quarterly={frequency:"quarterly",timezone:"UTC",times:["10:00"],weekday:7,occurrence:5,month:3,brief:"Check quarterly work"};
    expect(assistantSchedules({observation:[monthly],work:[quarterly]})).toEqual({observation:[monthly],work:[quarterly]});
    for(const invalid of [{...monthly,day:1},{...monthly,weekday:8},{...monthly,occurrence:0},{...monthly,occurrence:6},{...monthly,weekday:undefined},{...monthly,occurrence:undefined}]){
      expect(assistantSchedules({observation:[invalid],work:[]})).toBeUndefined();
    }
  });

});
