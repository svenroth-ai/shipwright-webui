import { describe,expect,it } from "vitest";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { beginReply,parseBrowserRequest,readConversation,viewReply } from "./org-assistant-chat-contract.js";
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
 // @covers FR-01.88
 it("round-trips dotted directories through context edits, history and unavailable references",()=>{
  const references=[".context/voice.md","Design v1.2/.brand.de/Grüsse.TXT","brief.md"];
  const saved={...context,references};
  const request={action:"contextSave" as const,...saved};
  expect(parseBrowserRequest(request)).toEqual(request);
  expect(viewReply({context:saved},request)).toEqual({context:saved});
  const list={contexts:[saved],conversations:[conversation]};
  expect(viewReply(list,{action:"list"})).toEqual(list);
  const read={conversation,sessionId:randomUUID(),cwd:path.resolve("synthetic"),policyHash:"a".repeat(64),
    stale:true,context:saved,contextHistory:[saved],turns:[],work:[],targets:[]};
  expect(viewReply(read,{action:"read",conversationId:id})).toMatchObject({context:saved,contextHistory:[saved],stale:true});
  const refresh={action:"refresh" as const,conversationId:id,revision:conversation.revision};
  expect(parseBrowserRequest(refresh)).toEqual(refresh);
  expect(viewReply({conversation},refresh)).toEqual({conversation});
  const turn={turnId:randomUUID(),text:"Test",at:now,status:"running"};
  const launch={sessionId:read.sessionId,policyHash:read.policyHash,resume:false,cwd:read.cwd,model:"sonnet",
    appendSystemPrompt:"Synthetic context",maxUsd:0.5,tools:[],missingReferences:references};
  expect(beginReply({conversation,turn,repeated:false,launch})?.launch?.missingReferences).toEqual(references);
 });
 // @covers FR-01.88
 it("fails closed on invalid directory segments, absolute paths and unsupported files",()=>{
  for(const path of ["../voice.md","./voice.md",".context/../voice.md","a/./voice.md","a//voice.md","a../voice.md",
    "/voice.md","C:/voice.md","..\\voice.md","%2e%2e/voice.md","a\u0000/voice.md","voice.md:stream","voice.pdf","a".repeat(238)+".md"]){
    const unsafe={...context,references:[path]};
    expect(parseBrowserRequest({action:"contextSave",...unsafe}),path).toBeNull();
    expect(viewReply({contexts:[unsafe],conversations:[]},{action:"list"}),path).toBeNull();
  }
 });

 it("rejects browser-only attempts to reserve or settle a turn and cannot save context learnings",()=>{
  expect(parseBrowserRequest({action:"begin",conversationId:id,text:"Synthetic"})).toBeNull();
  expect(parseBrowserRequest({action:"settle",conversationId:id})).toBeNull();
  expect(parseBrowserRequest({action:"contextSave",...context,learnings:[]})).toBeNull();
  expect(parseBrowserRequest({action:"contextSave",...context})).toMatchObject({contextId});
 });
 it("retains owned documents and empty membership without conflating omission and clearing",()=>{
  const documents=[{name:"Grüsse.md",text:"# Product"},{name:"Reference 2.md",text:"Example"}];
  const request={action:"contextSave" as const,...context,assistantIds:[],documents};
  expect(parseBrowserRequest(request)).toEqual(request);
  expect(viewReply({context:{...context,assistantIds:[],documents}},request)).toEqual({context:{...context,assistantIds:[],documents}});
  expect(viewReply({contexts:[{...context,documents}],conversations:[],contextDocumentsVersion:1},{action:"list"})).toMatchObject({contextDocumentsVersion:1,contexts:[{documents}]});
  expect(parseBrowserRequest({...request,documents:[]})).toMatchObject({documents:[]});
  const {documents:_omitted,...membershipOnly}=request;
  expect(parseBrowserRequest(membershipOnly)).not.toHaveProperty("documents");
  for(const invalid of [[{name:"CON.md",text:""}],[{name:"context.md",text:""}],[{name:"../voice.md",text:""}],[{name:" voice.md",text:""}],[{name:"Grüsse.md",text:""},{name:"GRÜSSE.MD",text:""}],[{name:"valid.md",text:"ä".repeat(8001)}]]){
    expect(parseBrowserRequest({...request,documents:invalid})).toBeNull();
  }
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
