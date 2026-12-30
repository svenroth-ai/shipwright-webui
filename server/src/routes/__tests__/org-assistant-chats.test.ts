import { parseClientFrame } from "../../chat/chat-frame-parse.js";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import type { Context } from "hono";
import type { WSEvents } from "hono/ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantConversationRuntime, installAssistantConversations } from "../../chat/assistant-conversation.js";
import { forgetModels, rememberModels } from "../../chat/chat-known-models.js";
import { ChatManager } from "../../chat/chat-manager.js";
import { harness } from "../../chat/chat-test-deps.js";
import { initLine, resultLine } from "../../chat/chat-fake-child.js";
import { installChatRuntime } from "../../chat/chat-registry.js";
import type { LeadwrightCliOutcome,runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { leadwrightStateDoc,makeAssistant,writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import type { ConversationRead, ConversationSummary, Turn } from "../org-assistant-chat-contract.js";
import { registerAssistantChatRoutes } from "../org-assistant-chats.js";

const at="2026-12-29T12:00:00Z";
const ok=(chat:unknown):LeadwrightCliOutcome=>({kind:"ok",reply:{contractVersion:1,ok:true,command:"assistant chat",chat:structuredClone(chat)}});
const missing:LeadwrightCliOutcome={kind:"refused",exit:"notFound",reply:{contractVersion:1,ok:false,command:"assistant chat",error:{code:"not-found",message:"Fixture not present"}}};
const headers={"content-type":"application/json",origin:"http://localhost"};
const cleanup:(()=>void)[]=[];
afterEach(()=>{for(const dispose of cleanup.splice(0))dispose();installAssistantConversations(undefined);});

function fixture() {
  const root=realpathSync(mkdtempSync(path.join(os.tmpdir(),"chat-ci-")));
  const sessionId=randomUUID(), id=randomUUID(), cwd=path.join(root,".assistant-chats","sessions",sessionId);
  mkdirSync(cwd,{recursive:true});
  writeLeadwrightState(root,leadwrightStateDoc({designer:makeAssistant("designer"),writer:makeAssistant("writer")}));
  const fake=harness();
  let data:ConversationRead|undefined;
  let held=false, failSettle=false;
  const scope={assistantId:"designer"};
  const launch={sessionId,sessionCostUsd:0,resume:false,cwd,policyHash:"a".repeat(64),model:"sonnet",appendSystemPrompt:"Synthetic guidance",maxUsd:0.5,missingReferences:[],tools:[]};
  const summary=(revision=1,status:ConversationSummary["status"]="idle"):ConversationSummary=>({conversationId:id,...scope,revision,title:"Synthetic",archived:false,updatedAt:at,status});
  const requestLog:Record<string,unknown>[]=[];
  const run:typeof runLeadwrightOperatorCli=vi.fn(async(_checkout,_args,opts)=>{
    const req=opts?.input?.chat as Record<string,unknown>;
    requestLog.push(req);
    if(req.action==="options") return req.assistantId==="designer"
      ? ok({models:["claude-sonnet-5-5"],modes:["dontAsk","plan"],defaultModel:"claude-sonnet-5-5",defaultMode:"dontAsk",private:"hidden"})
      : missing;
    if(req.action==="read") return data?ok({...data,guardedResume:"guardedResume" in launch}):missing;
    if(req.action==="rename" && data) data.conversation={...data.conversation,revision:data.conversation.revision+1,title:String(req.title)};
    if(req.action==="begin" && req.revision!==(data?.conversation.revision??0))
      return {kind:"refused",exit:"conflict",reply:{contractVersion:2,ok:false,command:"assistant chat",error:{code:"conflict",message:"Stale"}}};
    if(req.action==="begin"){
      if((req.options as {model?:string})?.model==="claude-revoked")
        return {kind:"refused",exit:"denied",reply:{contractVersion:2,ok:false,command:"assistant chat",error:{code:"denied",message:"Restricted",reason:"assistant-options-refused"}}};
      const turn:Turn={...(req.images ? {images:req.images as string[]} : {}),turnId:String(req.turnId),text:String(req.text),status:"running",at};
      const conversation=summary((data?.conversation.revision??0)+1,"running");
      const nextLaunch={...launch,...(req.options as object),resume:!!data,sessionCostUsd:data?.sessionCostUsd??0};
      data={conversation,turns:[...(data?.turns??[]),turn],contextHistory:[],work:[],targets:["writer"],sessionId,cwd,policyHash:launch.policyHash,sessionCostUsd:nextLaunch.sessionCostUsd,stale:false};
      return ok({conversation,turn,launch:nextLaunch,repeated:false});
    }
    if(req.action==="settle"){
      if(failSettle)return {kind:"not_configured"};
      const turn=data!.turns.at(-1)!;
      turn.status=req.status as Turn["status"];turn.reply=String(req.reply??"");
      data!.conversation=summary(data!.conversation.revision+1,turn.status==="interrupted"?"interrupted":"idle");
      if(typeof req.sessionCostUsd==="number")data!.sessionCostUsd=req.sessionCostUsd;
      return ok({conversation:data!.conversation,turn});
    }
    if(req.action==="list")return ok({conversations:data?[data.conversation]:[],contexts:[]});
    if(req.action==="board"||req.action==="assign")return ok({conversation:data?.conversation,work:[]});
    if(req.action==="rename"||req.action==="archive"||req.action==="refresh")return ok({conversation:{...data?.conversation,title:req.title??"Synthetic",archived:req.archived??false}});
    return {kind:"not_configured"};
  });
  let manager!:ChatManager;
  const runtime=new AssistantConversationRuntime({leadsRoot:root,run,holder:async()=>held,isLive:key=>manager.isLive(key),attached:key=>(manager.sessionOf(key)?.listenerCount??0)>0});
  manager=new ChatManager({...fake.deps,assistantConversations:runtime});
  cleanup.push(()=>{manager.killAll();rmSync(fake.cwd,{recursive:true,force:true});rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:50});});
  const app=new Hono();
  installAssistantConversations({conversations:runtime,manager});
  installChatRuntime({isLive:key=>manager.isLive(key),endTask:(key,reason)=>manager.endTask(key,reason),originAllows:()=>true});
  let ws:WSEvents|undefined;
  const upgrade=(factory:(c:Context)=>WSEvents|Promise<WSEvents>)=>async(c:Context)=>{ws=await factory(c);return c.json({upgraded:true});};
  registerAssistantChatRoutes(app,{honoHost:"127.0.0.1",leadsRoot:root,leadwrightCheckoutRoot:undefined,operatorGuard:async(_c,next)=>next()},upgrade as never);
  const post=(body:unknown,suffix="")=>app.request("/api/org/assistant-chats"+suffix,{method:"POST",headers,body:JSON.stringify(body)});
  return {id,root,cwd,fake,manager,runtime,scope,summary,launch,app,post,requestLog,read:()=>data,setData:(value:ConversationRead)=>{data=value},setHeld:(value:boolean)=>{held=value},failSettle:(value:boolean)=>{failSettle=value},ws:()=>ws};
}

// @covers FR-01.88
describe("scoped conversation routes and managed chat with a deterministic CLI and child",()=>{
  it("admits one turn, rejects duplicate text changes, keeps a verified warm child, and never creates a task",async()=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope);
    expect(f.runtime.has(key)).toBe(true);expect(f.runtime.history(key).items).toEqual([]);
    expect(f.runtime.verifyCwd(f.launch)).toBe(true);expect(f.runtime.verifyCwd({...f.launch,cwd:f.root})).toBe(false);
    const token=f.runtime.token(key),att=await f.manager.attachWhenReady(key,()=>undefined);
    const turn=randomUUID(), send=(clientId:string,text:string)=>f.manager.handle(key,{type:"send",clientId,text},att.session);
    expect(await send(turn,"Synthetic question")).toBeNull();
    expect(f.fake.children).toHaveLength(1);
    expect(f.fake.calls[0].argv).toContain("--strict-mcp-config");
    expect(f.fake.calls[0].argv).not.toContain("--add-dir");
    expect((await send(randomUUID(),"Competing turn"))?.code).toBe("turn_running");
    expect((await send(turn,"Changed question"))?.code).toBe("invalid_frame");
    expect(await send(turn,"Synthetic question")).toBeNull();
    expect(await f.runtime.bind(f.id,f.scope)).toBe(key);expect(f.runtime.token(key)).toBe(token);
    await expect(f.runtime.bind(f.id,{assistantId:"writer"})).rejects.toMatchObject({code:"invalid_frame"});
    f.fake.children[0].line(initLine({session_id:f.launch.sessionId,permissionMode:"dontAsk"}));
    f.fake.children[0].line(resultLine({result:"First answer",total_cost_usd:0.03}));
    await expect.poll(()=>att.session.meta().status).toBe("idle");
    expect(f.read()?.turns[0]).toMatchObject({turnId:turn,status:"completed",reply:"First answer"});
    expect(await send(randomUUID(),"Follow-up")).toBeNull();
    expect(f.fake.children).toHaveLength(1);
    f.fake.children[0].line(resultLine({result:"Second answer",total_cost_usd:0.07}));
    await expect.poll(()=>att.session.meta().status).toBe("idle");
    expect(f.runtime.history(key).items).toHaveLength(4);
    expect((await f.post({action:"read",conversationId:f.id})).status).toBe(200);
    expect(await (await f.post({action:"list"})).json()).toMatchObject({conversations:[{conversationId:f.id}]});
    expect((await f.post({action:"board"})).status).toBe(200);
    expect((await f.post({action:"assign",conversationId:f.id,requestId:randomUUID(),revision:4,target:"writer",brief:"Explicit work"})).status).toBe(200);
    expect((await f.post({action:"archive",conversationId:f.id,revision:4,archived:true})).status).toBe(200);
    expect(f.manager.isLive(key)).toBe(false);expect(f.fake.tasks.size).toBe(1);expect(f.fake.launched).toEqual([]);att();
  });
  it.each(["default","auto","acceptEdits","plan"] as const)("uses normal %s permissions and checks current access on approval",async mode=>{
    const f=fixture(), key=await f.runtime.bind(f.id,f.scope);
    Object.assign(f.launch,{tools:"native",maxUsd:mode==="auto" ? null : 0.5});
    const att=await f.manager.attachWhenReady(key,()=>undefined);
    const model="claude-sonnet-5-6";
    const frame={type:"send" as const,clientId:randomUUID(),text:"Review",assistantOptions:{model,mode}};
    expect(await f.manager.handle(key,frame,att.session)).toBeNull();
    const args=f.fake.calls[0].argv;
    expect(args).toEqual(expect.arrayContaining(["--permission-prompt-tool","stdio","--append-system-prompt-file"]));
    expect(args.includes("--max-budget-usd")).toBe(mode!=="auto");
    for(const flag of ["--tools","--max-turns","--disallowedTools","--strict-mcp-config","--setting-sources","--settings","--safe-mode","--restricted","--disable-slash-commands","--dangerously-skip-permissions"])
      expect(args).not.toContain(flag);
    const child=f.fake.children[0];
    child.line(initLine({model,permissionMode:mode,session_id:f.launch.sessionId,tools:["Bash","mcp__fixture__sample"]}));
    const ask=(id:string)=>child.line({type:"control_request",request_id:id,request:{subtype:"can_use_tool",tool_name:"mcp__fixture__sample",input:{value:1}}});
    ask("one");
    const decide=(id:string,decision:"allow"|"deny")=>f.manager.handle(key,{type:"permission",id:"req:"+id,decision},att.session);
    expect(await decide("one","allow")).toBeNull();
    expect(await decide("one","allow")).not.toBeNull();
    ask("two");
    f.fake.state.trusted=false;
    expect(await decide("two","allow")).toMatchObject({code:"session_ended"});
    f.fake.state.trusted=true;
    f.setData({...f.read()!,stale:true});
    expect(await decide("two","allow")).toMatchObject({code:"session_ended"});
    expect(await decide("two","deny")).toBeNull();
    expect(child.sentAll.filter(frame=>frame.type==="control_response")).toHaveLength(2);
    att();
  });

  it.each(["old cli","revoked trust"] as const)("refuses unsafe native starts or warm reuse after %s",async reason=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope);
    Object.assign(f.launch,{tools:"native",maxUsd:null});
    const att=await f.manager.attachWhenReady(key,()=>undefined);
    const model="claude-sonnet-5-6";
    const send=()=>f.manager.handle(key,{type:"send",clientId:randomUUID(),text:"Hello",assistantOptions:{model,mode:"auto"}},att.session);
    if(reason==="old cli"){
      f.fake.state.cli={ok:true,file:"claude",prefix:[],version:{raw:"2.0.1",parsed:{major:2,minor:0,patch:1}} as never};
      expect(await send()).toMatchObject({code:"chat_cli_unsupported"});
      expect(f.fake.children).toHaveLength(0);
    } else {
      expect(await send()).toBeNull();
      const child=f.fake.children[0];
      child.line(initLine({model,permissionMode:"auto",session_id:f.launch.sessionId}));
      child.line(resultLine({result:"Ready",total_cost_usd:1}));
      await vi.waitFor(()=>expect(att.session.meta().status).toBe("idle"));
      f.fake.state.trusted=false;
      expect(await send()).toMatchObject({code:"folder_not_trusted"});
      expect(child.sent).toHaveLength(1);
    }
    att();
  });

  it("accepts only a confirmed exit from Plan and does not reuse that child for another Plan turn",async()=>{
    const f=fixture(), key=await f.runtime.bind(f.id,f.scope);
    Object.assign(f.launch,{tools:"native",maxUsd:null});
    const att=await f.manager.attachWhenReady(key,()=>undefined);
    const model="claude-sonnet-5-6";
    const send=()=>f.manager.handle(key,{type:"send",clientId:randomUUID(),text:"Draft",assistantOptions:{model,mode:"plan"}},att.session);
    expect(await send()).toBeNull();
    const child=f.fake.children[0];
    child.line(initLine({model,permissionMode:"plan",session_id:f.launch.sessionId}));
    child.line({type:"control_request",request_id:"finish",request:{subtype:"can_use_tool",tool_name:"ExitPlanMode",input:{plan:"Proceed"}}});
    expect(await f.manager.handle(key,{type:"plan",id:"req:finish",decision:"approve"},att.session)).toBeNull();
    child.line({type:"system",subtype:"status",permissionMode:"default"});
    child.line(resultLine({result:"Done",total_cost_usd:1.25}));
    await vi.waitFor(()=>expect(att.session.meta().status).toBe("idle"));
    expect(await send()).toBeNull();
    expect(f.fake.children).toHaveLength(2);
    att();
  });

  it("pins each uploaded image to its bound conversation and restores its preview",async()=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope);
    Object.assign(f.launch,{tools:"native",maxUsd:null});
    const att=await f.manager.attachWhenReady(key,()=>undefined);
    const prefix="/api/org/assistant-chats/"+f.id;
    const form=new FormData();
    form.set("image",new File([Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13])],"fixture.png",{type:"image/png"}));
    const res=await f.app.request(prefix+"/paste-image",{method:"POST",headers:{host:"127.0.0.1","content-length":"500"},body:form});
    expect(res.status).toBe(200);
    const {path:file}=await res.json() as {path:string};
    const name=path.basename(file);
    expect((await f.app.request(prefix+"/image/"+name,{headers})).status).toBe(200);
    const other=await f.runtime.bind(randomUUID(),f.scope);
    const options={model:"claude-sonnet-5-6",mode:"default" as const};
    await expect(f.runtime.begin(other,randomUUID(),"Inspect",undefined,options,[file])).rejects.toMatchObject({code:"image_not_allowed"});
    expect(await f.manager.handle(key,{type:"send",clientId:randomUUID(),text:"Inspect",assistantOptions:options,images:[file]},att.session)).toBeNull();
    expect(f.read()?.turns[0].images).toEqual([name]);
    expect(file).toBe(name);
    expect(f.fake.calls[0].argv).toContain("--add-dir");
    for(let i=0;i<21;i++) {
      const upload=await f.app.request(prefix+"/paste-image",{method:"POST",headers:{host:"127.0.0.1","content-length":"500"},body:form});
      expect(upload.status).toBe(200);
    }
    expect((await f.app.request(prefix+"/image/"+name,{headers})).status).toBe(200);
    expect(JSON.stringify(f.fake.children[0].sent)).toContain(name);
    att();
  });

  it("projects only operator choices and replaces a warm child before a changed selection",async()=>{
    const f=fixture(), key=await f.runtime.bind(f.id,f.scope);
    const menu=await f.app.request("/api/org/assistant-chats/options/designer",{headers});
    expect(menu.status).toBe(200);
    expect(menu.headers.get("cache-control")).toBe("no-store");
    const model="claude-sonnet-5-5";
    expect(await menu.json()).toEqual({models:[model],modes:["dontAsk","plan"],defaultModel:model,defaultMode:"dontAsk"});
    expect((await f.app.request("/api/org/assistant-chats/options/missing",{headers})).status).toBe(503);
    const att=await f.manager.attachWhenReady(key,()=>undefined);
    const message=(options:object)=>parseClientFrame(JSON.stringify({type:"send",clientId:randomUUID(),text:"Review",assistantOptions:options}));
    for (const bad of [{model,mode:"bypassPermissions"},{model:"--injected",mode:"plan"},{model,mode:"plan",tools:["Read"]}])
      expect(()=>message(bad)).toThrow();
    const send=(mode:string)=>f.manager.handle(key,message({model,mode}),att.session);
    expect(await f.manager.handle(key,message({model:"claude-revoked",mode:"plan"}),att.session)).toMatchObject({code:"assistant_options_refused"});
    expect(f.fake.children).toHaveLength(0);
    expect(await send("dontAsk")).toBeNull();
    const child=f.fake.children[0];
    cleanup.push(forgetModels);
    const request=child.sentAll.find(frame=>frame.type==="control_request");
    expect(request?.request).toEqual({subtype:"initialize"});
    const catalogue={sonnet:"claude-sonnet-5-6",opus:"claude-opus-5-6",haiku:"claude-haiku-5-5"};
    child.line({type:"control_response",response:{subtype:"success",request_id:request?.request_id,response:{models:[
      ...Object.entries(catalogue).map(([value,resolvedModel])=>({value,resolvedModel})),
      {value:"default",resolvedModel:catalogue.opus},{value:"custom",resolvedModel:"arbitrary"},
    ]}}});
    await f.app.request("/api/org/assistant-chats/options/designer",{headers});
    expect(f.requestLog.at(-1)).toEqual({action:"options",assistantId:"designer",catalogue});
    child.line(initLine({model,permissionMode:"dontAsk",session_id:f.launch.sessionId}));
    child.line(resultLine({result:"Answer",total_cost_usd:0.02}));
    await expect.poll(()=>att.session.meta().status).toBe("idle");
    expect(await send("plan")).toBeNull();
    expect(f.requestLog.at(-1)).toMatchObject({action:"begin",catalogue});
    expect(f.fake.children).toHaveLength(2);
    expect(child.sent).toHaveLength(1);
    const args=f.fake.calls[1].argv;
    expect(args[args.indexOf("--model")+1]).toBe(model);
    expect(args[args.indexOf("--permission-mode")+1]).toBe("plan");
    expect(args[args.indexOf("--tools")+1]).toBe("");
    expect(args).toContain("--resume");
    f.fake.children[1].line(initLine({model,permissionMode:"plan",session_id:f.launch.sessionId}));
    f.fake.children[1].line(resultLine({result:"Plan",total_cost_usd:0.04}));
    await expect.poll(()=>att.session.meta().status).toBe("idle");
    expect(await f.manager.handle(key,message({model:catalogue.opus,mode:"plan"}),att.session)).toBeNull();
    expect(f.fake.children).toHaveLength(3);
    const changed=f.fake.calls[2].argv;
    expect(changed[changed.indexOf("--model")+1]).toBe(catalogue.opus);
    f.fake.children[2].line(initLine({model:"wrong",permissionMode:"plan",session_id:f.launch.sessionId}));
    await expect.poll(()=>f.read()?.conversation.status).toBe("interrupted");
    att();
  });
  it("supplies discovered aliases for omitted options unless the contract proves a legacy host",async()=>{
    cleanup.push(forgetModels);
    const model="claude-sonnet-5-6";
    rememberModels([{value:"sonnet",model}]);
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope);
    await f.runtime.begin(key,randomUUID(),"Legacy browser");
    expect(f.requestLog.at(-1)).toMatchObject({action:"begin",catalogue:{sonnet:model}});
    const calls:unknown[]=[];
    const runtime=new AssistantConversationRuntime({leadsRoot:f.root,isLive:()=>false,attached:()=>false,holder:async()=>false,
      run:async(_checkout,_args,opts)=>{
        calls.push(opts?.input?.chat);
        return opts?.requiredAssistantChatOptionsVersion
          ? {kind:"transport_failed",code:"command_unsupported",reason:"legacy",outcomeUnknown:false,missingFeature:"assistantChatOptions"}
          : missing;
      }});
    const request={action:"begin",text:"Legacy"};
    await runtime.invoke(request);
    expect(calls).toEqual([{...request,catalogue:{sonnet:model}},request]);
    await runtime.invoke({...request,options:{model,mode:"plan"}});
    expect(calls).toHaveLength(3);
  });
  it.each(["missing","model","status","result"])("rejects %s confirmation and ignores buffered output",async failure=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope),model="claude-sonnet-5-6";
    const att=await f.manager.attachWhenReady(key,()=>undefined);
    const frames:unknown[]=[];
    const detach=att.session.subscribe(frame=>frames.push(frame));
    const send=()=>f.manager.handle(key,{type:"send",clientId:randomUUID(),text:"Next",assistantOptions:{model,mode:"dontAsk"}},att.session);
    expect(await send()).toBeNull();
    const child=f.fake.children[0],session_id=f.launch.sessionId;
    if(failure==="model") child.line(initLine({model:"other",permissionMode:"dontAsk",session_id}));
    if(failure==="status"){
      child.line(initLine({model,permissionMode:"dontAsk",session_id}));
      child.line({type:"system",subtype:"status",permissionMode:"acceptEdits"});
    }
    if(failure!=="result") child.line({type:"assistant",message:{id:"a",content:[{type:"text",text:"Unverified output"}]}});
    child.line(resultLine({result:"Unverified output",total_cost_usd:0.001}));
    await expect.poll(()=>att.session.meta().status).toBe("idle");
    expect(f.requestLog.at(-1)).toMatchObject({action:"settle",status:"interrupted",costUsd:null,reply:""});
    expect(JSON.stringify(frames)).not.toContain("Unverified output");
    expect(JSON.stringify(att.session.snapshot())).toContain("Claude did not confirm");
    expect(child.killed).toBe(true);
    detach();att();
  });
  it("reuses a confirmed process without requiring a second init",async()=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope),model="claude-sonnet-5-6";
    const att=await f.manager.attachWhenReady(key,()=>undefined);
    for(const n of [1,2]){
      expect(await f.manager.handle(key,{type:"send",clientId:randomUUID(),text:"Next",assistantOptions:{model,mode:"plan"}},att.session)).toBeNull();
      expect(f.fake.children).toHaveLength(1);
      const child=f.fake.children[0];
      if(n===1) child.line(initLine({model,permissionMode:"plan",session_id:f.launch.sessionId}));
      child.line(resultLine({result:"Approved mode",total_cost_usd:0.01*n}));
      await expect.poll(()=>att.session.meta().status).toBe("idle");
      expect(f.read()?.turns.at(-1)?.status).toBe("completed");
    }
    att();
  });
  it("pins the checked holder without a second read on capable runtimes",async()=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope);
    Object.assign(f.launch,{guardedResume:true});
    await f.runtime.begin(key,randomUUID(),"First");
    await f.runtime.settle(key,{status:"completed",reply:"Answer",costUsd:0,sessionCostUsd:0});
    f.setHeld(true);
    await expect(f.runtime.begin(key,randomUUID(),"Blocked")).rejects.toMatchObject({code:"session_maybe_live_elsewhere"});
    f.setHeld(false);
    await f.runtime.begin(key,randomUUID(),"Second");
    expect(f.requestLog.map(r=>r.action)).toEqual(["read","begin","settle","begin"]);
    expect(f.requestLog.at(-1)).toMatchObject({revision:2,expected:{sessionId:f.launch.sessionId,policyHash:f.launch.policyHash}});
  });
  it("refreshes a renamed warm conversation once and keeps assignment revision unchanged",async()=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope);
    Object.assign(f.launch,{guardedResume:true});
    const att=await f.manager.attachWhenReady(key,()=>undefined);
    for(const revision of [0,3,5]){
      if(revision===3) expect((await f.post({action:"rename",conversationId:f.id,revision:2,title:"Updated"})).status).toBe(200);
      if(revision===5) expect((await f.post({action:"assign",conversationId:f.id,requestId:randomUUID(),revision,target:"writer",brief:"Explicit work"})).status).toBe(200);
      expect(await f.manager.handle(key,{type:"send",clientId:randomUUID(),text:"Next"},att.session)).toBeNull();
      expect(f.requestLog.at(-1)).toMatchObject({action:"begin",revision});
      expect(f.fake.children).toHaveLength(1);
      if(!revision) f.fake.children[0].line(initLine({session_id:f.launch.sessionId,permissionMode:"dontAsk"}));
      f.fake.children[0].line(resultLine({result:"Answer",total_cost_usd:0.01*(revision+1)}));
      await expect.poll(()=>att.session.meta().status).toBe("idle");
    }
    expect(f.requestLog.filter(r=>r.action==="read")).toHaveLength(2);
    att();
  });
  it("does not replay on external conflict or adopt a replaced session",async()=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope);
    Object.assign(f.launch,{guardedResume:true});
    await f.runtime.begin(key,randomUUID(),"First");
    await f.runtime.settle(key,{status:"completed",reply:"Done",costUsd:0,sessionCostUsd:0});
    f.setData({...f.read()!,conversation:f.summary(3)});
    await expect(f.runtime.begin(key,randomUUID(),"External rename")).rejects.toMatchObject({code:"session_ended"});
    expect(f.requestLog.at(-1)).toMatchObject({action:"begin",revision:2});
    f.setData({...f.read()!,sessionId:randomUUID()});
    await expect(f.runtime.begin(key,randomUUID(),"Again")).rejects.toMatchObject({code:"session_ended"});
    expect(f.requestLog.at(-1)?.action).toBe("read");
  });
  it("refuses failed authority, protects interrupted receipts and bounds history pages",async()=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope);
    await expect(f.runtime.bind(randomUUID(),{assistantId:"absent"})).rejects.toMatchObject({code:"assistant_task"});
    await expect(f.runtime.begin(key,randomUUID(),"/wrong")).rejects.toMatchObject({code:"invalid_frame"});
    await expect(f.runtime.begin(key,"bad","question")).rejects.toMatchObject({code:"invalid_frame"});
    const turnId=randomUUID();
    const launch=await f.runtime.begin(key,turnId,"Question");expect(launch?.sessionId).toBe(f.launch.sessionId);
    expect(await f.runtime.settle(key,{status:"completed",reply:"Answer",costUsd:null,sessionCostUsd:0.01})).toBe(true);
    expect(await f.runtime.begin(key,turnId,"Question")).toBeNull();
    f.setHeld(true);await expect(f.runtime.begin(key,randomUUID(),"new")).rejects.toMatchObject({code:"session_maybe_live_elsewhere"});f.setHeld(false);
    f.setData({...f.read()!,stale:true});await expect(f.runtime.begin(key,randomUUID(),"new")).rejects.toMatchObject({code:"session_ended"});
    f.setData({...f.read()!,stale:false,conversation:f.summary(5,"running"),turns:[{turnId:randomUUID(),status:"running",text:"Pending",at}]});
    expect(await f.runtime.recover(f.id,4)).toBeNull();
    expect((await f.post({revision:5},`/${f.id}/recover`)).status).toBe(200);
    const turns=Array.from({length:35},()=>({turnId:randomUUID(),status:"completed" as const,text:"Synthetic",at,reply:"x".repeat(100000)}));
    f.setData({...f.read()!,conversation:f.summary(8),turns});
    await f.runtime.bind(f.id,f.scope);
    const page=f.runtime.history(key);expect(page.older).toBeDefined();
    expect((await f.post({before:page.older!.before,token:"b".repeat(64)},`/${f.id}/older`)).status).toBe(409);
    expect((await f.post(page.older,`/${f.id}/older`)).status).toBe(200);
    expect((await f.post({before:0,token:"x"},`/${f.id}/older`)).status).toBe(400);
    expect((await f.post({action:"begin",conversationId:f.id})).status).toBe(400);
    const beforeUpgrade=f.requestLog.length;
    expect((await f.app.request(`/api/org/assistant-chats/${f.id}/ws?assistantId=designer`,{headers})).status).toBe(200);
    expect(f.ws()).toBeDefined();
    expect(f.requestLog.slice(beforeUpgrade).map(row=>row.action)).toEqual(["read"]);
    expect((await f.app.request(`/api/org/assistant-chats/${f.id}/ws?assistantId=designer&contextRevision=5`,{headers})).status).toBe(400);
    expect((await f.app.request(`/api/org/assistant-chats/${f.id}/ws?assistantId=writer`,{headers})).status).toBe(409);
  });
  it("settles a cancelled or refused spawn as interrupted and leaves recovery possible",async()=>{
    const f=fixture(),key=await f.runtime.bind(f.id,f.scope),att=await f.manager.attachWhenReady(key,()=>undefined);
    f.fake.state.trusted=false;
    expect((await f.manager.handle(key,{type:"send",text:"No access",clientId:randomUUID()},att.session))?.code).toBe("folder_not_trusted");
    await expect.poll(()=>f.read()?.conversation.status).toBe("interrupted");
    f.fake.state.trusted=true;
    expect(await f.manager.handle(key,{type:"send",text:"Retry explicitly",clientId:randomUUID()},att.session)).toBeNull();
    f.failSettle(true);f.fake.children[0].emitExit(1);
    await expect.poll(()=>att.session.meta().status).toBe("idle");
    expect(f.read()?.conversation.status).toBe("running");
    f.failSettle(false);expect(await f.runtime.recover(f.id,f.read()!.conversation.revision)).not.toBeNull();att();
  });
});
