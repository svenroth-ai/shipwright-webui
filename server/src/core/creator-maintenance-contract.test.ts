import { expect, it } from "vitest";
import { maintenanceChoiceRequest, maintenanceState } from "./creator-maintenance-contract.js";

const sources = [
  {id:"S1",kind:"skill",label:"Current skill",excerpt:"Use concise wording."},
  {id:"H1",kind:"rejected",label:"Rejected decision",excerpt:"Remove the owner."},
];
const finding = {id:"F1",kind:"overlap",title:"Combine rules",recommendation:"Preserve the owner.",sources:["S1","H1"],authority:["S1"],unresolved:false};
const review = {reviewed:["S1","H1"],findings:[finding]};
const state = {sources,incomplete:false,digest:"a".repeat(64)};
const choice = {token:"b".repeat(64),revision:2,review,selected:["F1"]};

it("projects only a complete source-bound selection with authentic authority",()=>{
  expect(maintenanceState({...state,choice})).toEqual({...state,choice});
  expect(maintenanceState({...state,choice:{...choice,review:{...review,reviewed:["S1"]}}})).toBeNull();
  expect(maintenanceState({...state,choice:{...choice,review:{...review,findings:[{...finding,authority:["H1"]}]}}})).toBeNull();
  expect(maintenanceChoiceRequest({...review,findings:[{...finding,sources:["S1"],authority:["H1"]}]},["F1"])).toBeNull();
  expect(maintenanceChoiceRequest({...review,findings:[{...finding,unresolved:true}]},["F1"])).toBeNull();
});
