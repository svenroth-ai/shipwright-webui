import { expect, it } from "vitest";
import { parse, view } from "./org-skill-creator-contract.js";
import { pickCurrentLearnings } from "./org-learnings.js";

const plan = {name:"reviewer",intent:"Review notes",capabilities:["Check"],scenarios:["A note"],boundaries:[],instructions:"Check a note."};
const base = {revision:1,messages:[],ready:true,audit:"checked",costUsd:0,plan};
const step = (name:string) => ({name,config:{limit:1},transform:{code:"(input, config) => input.slice(0, config.limit)",tests:[{input:"abc",expected:"a"},{input:"bcd",expected:"b"}]}});

// @covers FR-01.84
it("accepts legacy singular plans and canonical effective steps including retained checks",()=>{
  const read=parse({action:"read"})!;
  const fresh=step("new-check"),retained=step("retained-check");
  expect(view({...base,plan:{...plan,step:fresh}},read)?.plan).toMatchObject({step:fresh});
  expect(view({...base,plan:{...plan,steps:[fresh]},steps:[retained,fresh]},read)?.steps).toEqual([retained,fresh]);
  const invalid = [
    {...base,plan:{...plan,step:fresh,steps:[retained]}},
    {...base,plan:{...plan,steps:[fresh]},steps:[retained]},
    {...base,plan:{...plan,steps:[fresh]},steps:[fresh,fresh]},
    {...base,steps:Array.from({length:9},(_,i)=>step("check-"+i))},
    {...base,steps:[{...fresh,transform:{...fresh.transform,tests:[fresh.transform.tests[0]]}}]},
    {...base,steps:[{...fresh,config:{unsafe:{}}}]},
  ];
  for(const raw of invalid) expect(view(raw,read)).toBeNull();
});

// @covers FR-01.84
it("projects archive receipts only for the matching activation and genuinely incorporated selected lines",()=>{
  const source={assistantId:"planner",learnings:[{line:1,hash:"a".repeat(16)},{line:2,hash:"b".repeat(16)}]};
  const coverage=[{lines:[1],capability:1,treatment:"Check a note.",unresolved:false,incorporated:true},{lines:[2],capability:1,treatment:"Check a note.",unresolved:false,incorporated:false}];
  const saved={...base,ready:false,folder:"/skills/reviewer",source,coverage};
  const activate=parse({action:"activate",revision:1,assistantRevision:5})!;
  expect(view({...saved,archivedLines:[1]},activate)?.archivedLines).toEqual([1]);
  const noNew = {...saved, source:{assistantId:"planner",learnings:[]},coverage:[]};
  expect(view({...noNew,archivedLines:[]},activate)?.archivedLines).toEqual([]);
  expect(view({...noNew,archivedLines:[1]},activate)).toBeNull();
  const later = {...saved, source:{assistantId:"planner",learnings:[source.learnings[1]]},coverage:[{...coverage[1],incorporated:true}]};
  expect(view({...later,archivedLines:[2]},activate)?.archivedLines).toEqual([2]);
  expect(view({...later,archivedLines:[1,2]},activate)).toBeNull();
  for(const archivedLines of [[2],[3],[1,1]]) expect(view({...saved,archivedLines},activate)).toBeNull();
  expect(view({...saved,archivedLines:[1]},parse({action:"read"})!)).toBeNull();
});

// @covers FR-01.71
it("preserves a backend archive tag only on a valid folded learning line",()=>{
  const line={line:1,text:"A learning",hash:"a".repeat(16),folded:true,valid:true,archivedBy:"reviewer-v2"};
  const list={lines:[line],unfolded:0,listHash:"b".repeat(16)};
  expect(pickCurrentLearnings(list)?.lines).toEqual([line]);
  expect(pickCurrentLearnings({...list,lines:[{...line,folded:false}]})).toBeNull();
  expect(pickCurrentLearnings({...list,lines:[{...line,archivedBy:"../other"}]})).toBeNull();
});
