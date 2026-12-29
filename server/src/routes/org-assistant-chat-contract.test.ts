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
