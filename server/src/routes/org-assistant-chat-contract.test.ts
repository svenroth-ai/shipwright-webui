import { describe,expect,it } from "vitest";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { parseBrowserRequest,readConversation,viewReply } from "./org-assistant-chat-contract.js";
const now="2026-12-28T08:00:00Z";
const assistantId="designer";
const id=randomUUID(),contextId=randomUUID();
const conversation={conversationId:id,assistantId,contextId,contextRevision:101,revision:2200,title:"Synthetic long chat",archived:false,updatedAt:now,status:"idle"};
const context={contextId,revision:101,name:"Synthetic product",brief:"",assistantIds:[assistantId],references:[]};
describe("assistant conversation contract",()=>{
 // @covers FR-01.88
 it("keeps admitted history beyond 1,000 messages and 100 context revisions; browser metadata contains no technical identity",()=>{
  const read={conversation,sessionId:randomUUID(),cwd:path.resolve("synthetic"),policyHash:"a".repeat(64),stale:false,context,
    contextHistory:Array.from({length:101},(_,i)=>({...context,revision:i+1})),
    turns:Array.from({length:1100},(_,i)=>({turnId:randomUUID(),text:"Input "+i,at:now,status:"completed",reply:"Answer "+i})),work:[],targets:[]};
  expect(readConversation(read)?.turns).toHaveLength(1100);
  expect(readConversation(read)?.contextHistory).toHaveLength(101);
  const projected=viewReply(read,{action:"read",conversationId:id});
  expect(projected).not.toHaveProperty("cwd");
  expect(projected).not.toHaveProperty("policyHash");
  expect(projected).not.toHaveProperty("sessionId");
  expect(projected).toMatchObject({turns:read.turns.slice(-20)});
 });
 it("rejects browser-only attempts to reserve or settle a turn and cannot save context learnings",()=>{
  expect(parseBrowserRequest({action:"begin",conversationId:id,text:"Synthetic"})).toBeNull();
  expect(parseBrowserRequest({action:"settle",conversationId:id})).toBeNull();
  expect(parseBrowserRequest({action:"contextSave",...context,learnings:[]})).toBeNull();
  expect(parseBrowserRequest({action:"contextSave",...context})).toMatchObject({contextId});
 });
 it("requires exact verified snapshot identity and drops any host path",()=>{
  const requested={action:"preview" as const,conversationId:id,outputId:"out-synthetic"};
  const answer={outputId:"out-synthetic",name:"Synthetic",format:"markdown",text:"# Approved",sha256:"b".repeat(64),path:"private/path"};
  expect(viewReply(answer,requested)).toEqual({outputId:answer.outputId,name:answer.name,format:answer.format,text:answer.text,sha256:answer.sha256});
  expect(viewReply({...answer,outputId:"another"},requested)).toBeNull();
 });
});
describe("assistant work and context projection",()=>{
  const work={conversationId:id,requestId:randomUUID(),id:"work",owner:"designer",assignee:"writer",brief:"Review",status:"closed",at:now,updatedAt:now,taskId:"task",parent:"parent",itemId:"item",outputId:"output",approvedOutputId:"approved",proposedOutputId:"proposed",progress:"Done",private:"hidden"};
  it("keeps exact approved link and assignment identity without unrelated work",()=>{
    const {private:_ignored,...expected}=work;
    expect(viewReply({work:[work]},{action:"board"})).toEqual({work:[expected]});
    const request={action:"assign" as const,conversationId:id,requestId:work.requestId,revision:4,target:"writer",brief:"Review"};
    expect(parseBrowserRequest(request)).toEqual(request);
    expect(viewReply({conversation,work:[work,{...work,conversationId:randomUUID()}]},request)).toEqual({conversation,work:[expected]});
    expect(viewReply({work:[{...work,status:"unknown"}]},{action:"board"})).toBeNull();
    expect(viewReply({work:[{...work,taskId:42}]},{action:"board"})).toBeNull();
    expect(parseBrowserRequest({...request,brief:" "})).toBeNull();
  });
  it("retains context learning identity while refusing browser-supplied context learning writes",()=>{
    const learned={...context,learnings:[{decisionId:"D123",assistantId,text:"Synthetic"}]};
    expect(viewReply({contexts:[learned],conversations:[conversation]},{action:"list"})).toEqual({contexts:[learned],conversations:[conversation]});
    expect(viewReply({context:learned},{action:"contextSave",...context})).toEqual({context:learned});
    expect(viewReply({context:{...learned,learnings:[{decisionId:"D",assistantId,text:5}]}},{action:"contextSave",...context})).toBeNull();
    expect(parseBrowserRequest({action:"list",archived:true,query:"Design",assistantId})).toEqual({action:"list",archived:true,query:"Design",assistantId});
    expect(parseBrowserRequest({action:"rename",conversationId:id,revision:4,title:"New"})).toEqual({action:"rename",conversationId:id,revision:4,title:"New"});
    expect(parseBrowserRequest({action:"archive",conversationId:id,revision:4,archived:true})).toEqual({action:"archive",conversationId:id,revision:4,archived:true});
    expect(parseBrowserRequest({action:"refresh",conversationId:id,revision:4})).toEqual({action:"refresh",conversationId:id,revision:4});
  });
});
