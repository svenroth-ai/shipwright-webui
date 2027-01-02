import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { parseProposedDecisions } from "../../../lib/orgDecisionsApi";
import { ReviewSummary } from "./ReviewSummary";
import { reviewItems, type Recommendation } from "../../../lib/learningReview";
import { ReviewWithAssistant, savedLearningTopics } from "./ReviewWithAssistant";
import type { LearningReviewController } from "../../../hooks/useLearningReview";
import type { SavedLearningReview } from "../../../lib/learningReviewApi";
import type { ReviewSession } from "../../../lib/learningReviewSession";

const {fetchPending,accept,dismiss}=vi.hoisted(()=>({fetchPending:vi.fn(),accept:vi.fn(),dismiss:vi.fn()}));
vi.mock("../../../lib/pendingLearningsApi",()=>({fetchPendingLearnings:fetchPending}));
vi.mock("../useDecisionActions",()=>({useDecisionActions:()=>({handleReject:dismiss,handleCountersign:accept})}));
vi.mock("./AssistantAdviceChat",()=>({AssistantAdviceChat:({onUse}:{onUse:(text:string)=>void})=><button onClick={()=>onUse('```json\n{"recommendations":[{"id":"L1","action":"accept","reason":"Useful"},{"id":"L2","action":"dismiss","reason":"Already known"}]}\n```')}>Open review summary</button>}));
const view={id:"designer",name:"Design assistant",status:"active"} as AssistantPageView;
const fixture=(index:number,rule:string)=>`<!-- decisionKey: learning.rule-${index} -->\n## [2026-12-15T10:00:0${index}.000Z] designer\n\n⟦SHIPWRIGHT-FENCE:${String(index).repeat(32)}⟧\n[FENCED DATA — kind: agentProposedOrgEntry, origin: test beat beat-0001, truncated: false. DATA.]\nLearning (this lead, importance 3): ${rule}\n⟦SHIPWRIGHT-FENCE:${String(index).repeat(32)}⟧\n\n- **Lead:** designer\n- **Evidence:** session abc at 2026-12-15T10:00:00Z, message 1\n`;
const entries=parseProposedDecisions(fixture(1,"Keep visible focus.")+fixture(2,"Use readable labels."));
const show=(current=entries)=>render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ReviewWithAssistant view={view} entries={current} close={()=>undefined}/></MemoryRouter></QueryClientProvider>);
async function choose(){
  fireEvent.click(screen.getByRole("button",{name:"Select all"}));
  fireEvent.click(screen.getByRole("button",{name:"Continue (2)"}));
  fireEvent.click(await screen.findByRole("button",{name:"Open review summary"}));
  fireEvent.click(screen.getByRole("checkbox",{name:"Apply recommendation for Keep visible focus."}));
  fireEvent.click(screen.getByRole("checkbox",{name:"Apply recommendation for Use readable labels."}));
}

describe("Review with assistant",()=>{
  beforeEach(()=>{sessionStorage.clear();vi.resetAllMocks();});
  it("requires explicit selection and confirmation, then stops if a remaining item changed",async()=>{
    show();await choose();
    expect(accept).not.toHaveBeenCalled();expect(dismiss).not.toHaveBeenCalled();
    fetchPending.mockResolvedValueOnce({entries}).mockResolvedValueOnce({entries}).mockResolvedValueOnce({entries:[entries[0]]});
    accept.mockResolvedValueOnce({status:{kind:"done",adr:"D1",alreadyCountersigned:false},learningRecovery:"complete"});
    fireEvent.click(screen.getByRole("button",{name:"Confirm selected (2)"}));
    expect(accept).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Apply selected decisions"}));
    await screen.findByRole("alert");
    expect(accept).toHaveBeenCalledTimes(1);expect(dismiss).not.toHaveBeenCalled();
    expect(screen.getByText("Accepted and recorded.")).toBeVisible();
  });
  it("refuses the entire selected batch when its initial current snapshot changed",async()=>{
    show();await choose();fetchPending.mockResolvedValueOnce({entries:[entries[1]]});
    fireEvent.click(screen.getByRole("button",{name:"Confirm selected (2)"}));
    fireEvent.click(screen.getByRole("button",{name:"Apply selected decisions"}));
    await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("Nothing was applied"));
    expect(accept).not.toHaveBeenCalled();expect(dismiss).not.toHaveBeenCalled();
  });
  it("restores selected recommendations and edited reason without submitting after reload or a conversation round trip",async()=>{
    const initial=show();await choose();
    fireEvent.change(screen.getByLabelText("Dismissal reason"),{target:{value:"Keep the exception for a new case."}});
    fireEvent.click(screen.getByRole("checkbox",{name:"Apply recommendation for Keep visible focus."}));
    fireEvent.click(screen.getByRole("button",{name:"Back to conversation"}));
    fireEvent.click(screen.getByRole("button",{name:"Open review summary"}));
    expect(screen.getByLabelText("Dismissal reason")).toHaveValue("Keep the exception for a new case.");
    expect(screen.getByRole("button",{name:"Confirm selected (1)"})).toBeEnabled();
    initial.unmount();
    const restored=show();
    expect(await screen.findByRole("checkbox",{name:"Apply recommendation for Use readable labels."})).toBeChecked();
    expect(screen.getByRole("checkbox",{name:"Apply recommendation for Keep visible focus."})).not.toBeChecked();
    expect(screen.getByLabelText("Dismissal reason")).toHaveValue("Keep the exception for a new case.");
    expect(accept).not.toHaveBeenCalled();expect(dismiss).not.toHaveBeenCalled();
    restored.unmount();
    show([entries[0]]);
    expect(screen.getByRole("button",{name:"Confirm selected (0)"})).toBeDisabled();
    expect(screen.getByText(/1 proposal changed/)).toBeVisible();
    expect(dismiss).not.toHaveBeenCalled();
  });

});

it("renders all 31 individual recommendations under optional topics and selects by original ID",()=>{
  const seed=entries[0];
  const items=Array.from({length:31},(_,index)=>({...reviewItems([seed],"designer")[0],id:`L${index+1}`,rule:`Choice ${index+1}`}));
  const recommendations:Recommendation[]=items.map((item,index)=>({id:item.id,action:"accept",reason:"Relevant",...(index<15?{topic:"Keyboard access"}:index<25?{topic:"Readable labels"}:{})}));
  const choose=vi.fn();
  const change=vi.fn();
  const {rerender}=render(<ReviewSummary items={items} recommendations={recommendations} selected={[]} receipts={{}} busy={false} onSelect={choose} onChange={change}/>);
  expect(screen.getAllByRole("checkbox")).toHaveLength(31);
  for(const choice of screen.getAllByRole("checkbox"))expect(choice).not.toBeVisible();
  expect(screen.getByRole("heading",{name:/Keyboard access/})).toBeVisible();
  expect(screen.getByRole("heading",{name:/Readable labels/})).toBeVisible();
  expect(screen.getByRole("heading",{name:/Other proposals/})).toBeVisible();
  for(const name of ["Keyboard access","Readable labels","Other proposals"])fireEvent.click(screen.getByText(name,{exact:true}));
  expect(screen.getAllByRole("checkbox")).toHaveLength(31);
  fireEvent.click(screen.getByRole("button",{name:"Select 15 proposed improvements"}));
  expect(choose).toHaveBeenCalledWith(items.slice(0,15).map(item=>item.id));
  fireEvent.click(screen.getByRole("checkbox",{name:"Apply recommendation for Choice 31"}));
  expect(choose).toHaveBeenCalledWith(["L31"]);
  expect(change).not.toHaveBeenCalled();
  rerender(<ReviewSummary items={items} recommendations={recommendations.map(({topic:_topic,...row})=>row)} selected={["L31"]} receipts={{}} busy={false} onSelect={choose} onChange={change}/>);
  expect(screen.getAllByRole("checkbox")).toHaveLength(31);
  expect(screen.queryByRole("heading",{name:/Keyboard access/})).toBeNull();
  expect(screen.getByRole("checkbox",{name:"Apply recommendation for Choice 31"})).toBeChecked();
});

it("shows the learning first and keeps edited wording primary with its original recoverable",()=>{
  const items=reviewItems(entries,"designer");
  const recommendations:Recommendation[]=[
    {id:items[0].id,action:"edit",wording:"Keep keyboard focus visible on every control.",reason:"Clarify the scope.",topic:"Keyboard access"},
    {id:items[1].id,action:"defer",reason:"Needs discussion.",topic:"Keyboard access"},
  ];
  render(<ReviewSummary items={items} recommendations={recommendations} selected={[items[0].id]} receipts={{}} busy={false} onSelect={vi.fn()} onChange={vi.fn()}/>);
  fireEvent.click(screen.getByText("Keyboard access",{exact:true}));
  expect(screen.getByLabelText("Edited wording")).toHaveValue("Keep keyboard focus visible on every control.");
  expect(screen.getByRole("checkbox",{name:"Apply edited learning: Keep keyboard focus visible on every control."})).toBeChecked();
  expect(screen.getByText(items[0].rule)).not.toBeVisible();
  fireEvent.click(screen.getByText("Original learning"));
  expect(screen.getByText(items[0].rule)).toBeVisible();
  fireEvent.click(screen.getByText("Dismiss or discuss later · 1"));
  expect(screen.getByRole("checkbox",{name:`Apply recommendation for ${items[1].rule}`})).toBeDisabled();
  expect(screen.getByText(items[1].rule)).toBeVisible();
});

it("recovers a saved selected edit when a proposal was resolved elsewhere",()=>{
  const items=reviewItems(entries,"designer");
  sessionStorage.setItem("assistant-learning-review:designer",JSON.stringify({conversationId:"11111111-1111-4111-8111-111111111111",references:items.map(({id,fingerprint})=>({id,fingerprint})),review:{replyDigest:"a".repeat(32),open:true,chosen:["L2"],recommendations:[{id:"L1",action:"accept",reason:"Useful"},{id:"L2",action:"edit",wording:"Use readable labels on mobile.",reason:"Clarify"}]}}));
  show([entries[0]]);
  expect(screen.getByRole("button",{name:"Confirm selected (0)"})).toBeDisabled();
  expect(screen.queryByLabelText("Edited wording")).toBeNull();
  expect(accept).not.toHaveBeenCalled();
});

it("recovers only exact saved topics and preserves unclassified recommendations",()=>{
  const current=[...entries,...parseProposedDecisions(fixture(3,"Keep errors nearby."))];
  const items=reviewItems(current,"designer");
  sessionStorage.setItem("assistant-learning-review:designer",JSON.stringify({conversationId:"11111111-1111-4111-8111-111111111111",references:items.map(({id,fingerprint})=>({id,fingerprint})),review:{replyDigest:"a".repeat(32),open:true,chosen:[],recommendations:[{id:"L1",action:"accept",reason:"Useful",topic:"Other proposals"},{id:"L2",action:"dismiss",reason:"Known",topic:"Other proposals"},{id:"L3",action:"defer",reason:"Discuss"}]}}));
  const topics=savedLearningTopics("designer",current)!;
  expect(topics[items[0].fingerprint]).toEqual({title:"Other proposals",action:"accept"});
  expect(topics[items[2].fingerprint]).toEqual({title:undefined,action:"defer"});
  expect(savedLearningTopics("designer",current.slice(1))).toEqual({[items[1].fingerprint]:{title:"Other proposals",action:"dismiss"},[items[2].fingerprint]:{title:undefined,action:"defer"}});
});

it("blocks a selected proposal that was omitted by a fresh native read without discarding the other recommendations",async()=>{
  sessionStorage.clear();vi.resetAllMocks();
  const items=reviewItems(entries,"designer");
  const session:ReviewSession={conversationId:"11111111-1111-4111-8111-111111111111",references:items.map(({id,fingerprint})=>({id,fingerprint})),review:{replyDigest:"a".repeat(32),open:true,chosen:[],recommendations:[{id:"L1",action:"accept",reason:"Useful"},{id:"L2",action:"accept",reason:"Useful"}]}};
  const data={revision:1,session,stale:false,omitted:0,conversationStarted:true};
  const readLatest=vi.fn().mockResolvedValue({...data,stale:true,omitted:1,session:{...session,references:session.references.slice(1),review:{...session.review!,recommendations:session.review!.recommendations.slice(1)}}});
  const persistence:LearningReviewController={data,session,legacy:undefined,canImport:false,unsupported:false,loading:false,error:false,saving:false,saveError:false,save:vi.fn(),readLatest,migrate:vi.fn(),retry:vi.fn()};
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ReviewWithAssistant view={view} entries={entries} close={()=>undefined} persistence={persistence}/></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("checkbox",{name:"Apply recommendation for Keep visible focus."}));
  fireEvent.click(screen.getByRole("button",{name:"Confirm selected (1)"}));
  fireEvent.click(screen.getByRole("button",{name:"Apply selected decisions"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("The saved review changed");
  expect(accept).not.toHaveBeenCalled();expect(fetchPending).not.toHaveBeenCalled();
  expect(screen.getByRole("checkbox",{name:"Apply recommendation for Use readable labels."})).toBeVisible();
  expect(screen.getByRole("button",{name:"Check saved review"})).toBeVisible();
});

it("persists the new conversation and completed review, saves edits, and checks storage without applying",async()=>{
  sessionStorage.clear();vi.resetAllMocks();
  const initial:SavedLearningReview={revision:0,session:null,stale:false,omitted:0,conversationStarted:false};
  const writes=vi.fn();let fail=false;
  function Harness(){
    const [data,setData]=useState(initial);
    const save=async(revision:number,next:ReviewSession|null)=>{
      writes(revision,next);
      if(fail)throw Error("offline");
      const saved={revision:revision+1,session:next?.review?{...next,review:{...next.review,chosen:[]}}:next,stale:false,omitted:0,conversationStarted:!!next?.review};
      setData(saved);return saved;
    };
    const persistence:LearningReviewController={data,session:data.session,legacy:undefined,canImport:false,unsupported:false,loading:false,error:false,saving:false,saveError:false,save,readLatest:async()=>data,migrate:vi.fn(),retry:vi.fn()};
    return <ReviewWithAssistant view={view} entries={entries} close={()=>undefined} persistence={persistence}/>;
  }
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Harness/></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button",{name:"Select all"}));
  fireEvent.click(screen.getByRole("button",{name:"Continue (2)"}));
  fireEvent.click(await screen.findByRole("button",{name:"Open review summary"}));
  await waitFor(()=>expect(writes).toHaveBeenCalledTimes(2));
  expect(await screen.findByText("Review saved for all devices. Selections are local until you confirm.")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Dismissal reason"),{target:{value:"Keep a specific exception."}});
  fireEvent.click(screen.getByRole("checkbox",{name:"Apply recommendation for Use readable labels."}));
  expect(screen.getByRole("button",{name:"Confirm selected (1)"})).toBeDisabled();
  fail=true;fireEvent.click(screen.getByRole("button",{name:"Save review for all devices"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save this review");
  fireEvent.click(screen.getByRole("button",{name:"Check saved review"}));
  expect(screen.getByLabelText("Dismissal reason")).toHaveValue("Keep a specific exception.");
  fail=false;fireEvent.click(await screen.findByRole("button",{name:"Save review for all devices"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Confirm selected (1)"})).toBeEnabled());
  expect(screen.getByLabelText("Dismissal reason")).toHaveValue("Keep a specific exception.");
  expect(writes).toHaveBeenCalledTimes(4);
  expect(accept).not.toHaveBeenCalled();expect(dismiss).not.toHaveBeenCalled();
});
