import { describe, expect, it } from "vitest";
import { creatorTeam, creatorTeamStatus } from "./creator-team-contract.js";

const first="11111111-2222-4333-8444-555555555555";
const second="22222222-3333-4444-8555-666666666666";
const plan={brief:"Synthetic team",roles:[{roleId:first,label:"Lead",purpose:"Coordinate",approach:"reuse",assistantId:"lead",needs:[]},{roleId:second,label:"Writer",purpose:"Write",approach:"create",needs:[first]}],handoffs:[{from:first,to:second,brief:"Brief"},{from:second,to:first,brief:"Result"}],openQuestions:[]};

describe("creator team wire contract",()=>{
  it("retains distinct roles and permits reciprocal handoffs without implying permission",()=>{
    expect(creatorTeam(plan)).toEqual(plan);
    expect(creatorTeam({...plan,roles:[{...plan.roles[0],roleId:"lead"},{...plan.roles[1],roleId:"writer",needs:["lead"]}],handoffs:[]},true)).not.toBeNull();
  });
  it("rejects unknown links, duplicate assistants, dependencies and model-claimed child IDs",()=>{
    expect(creatorTeam({...plan,roles:[plan.roles[0],{...plan.roles[1],needs:["unknown"]}]})).toBeNull();
    expect(creatorTeam({...plan,roles:[plan.roles[0],{...plan.roles[1],assistantId:"lead"}]})).toBeNull();
    expect(creatorTeam({...plan,roles:[{...plan.roles[0],needs:[second]},plan.roles[1]]})).toBeNull();
    expect(creatorTeam({...plan,roles:[plan.roles[0],{...plan.roles[1],childDraftId:second}]},true)).toBeNull();
    expect(creatorTeam({...plan,handoffs:[{from:first,to:first,brief:"Invalid"}]})).toBeNull();
  });
  it("accepts authoritative status and refuses invented permission or unknown role",()=>{
    const statuses={roles:[{roleId:first,assistantId:"lead",status:"active",revision:1,stage:"acts",child:"unlinked"},{roleId:second,status:"unlinked",child:"reserved"}],handoffs:[{from:first,to:second,status:"unlinked"}]};
    expect(creatorTeamStatus(statuses)).toEqual(statuses);
    expect(creatorTeamStatus({...statuses,handoffs:[{from:first,to:second,status:"allowed"}]})).toBeNull();
    expect(creatorTeamStatus({...statuses,roles:[statuses.roles[0]]})).toBeNull();
  });
});
