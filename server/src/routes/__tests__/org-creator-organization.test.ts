import { mkdirSync,mkdtempSync,realpathSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach,expect,it,vi } from "vitest";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import WebSocket from "ws";
import { registerSkillCreatorRoute } from "../org-skill-creator.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { installChatRuntime } from "../../chat/chat-registry.js";
import { createChatOriginVerdict } from "../../chat/chat-guard.js";
import { ChatManager } from "../../chat/chat-manager.js";
import { harness } from "../../chat/chat-test-deps.js";
import { initLine,resultLine } from "../../chat/chat-fake-child.js";
import { CreatorWorkspaceTasks,creatorTaskId,installCreatorChatRuntime } from "../../chat/creator-workspace.js";
import type { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import type { ChatServerFrame } from "../../chat/chat-types.js";
import { makeAssistant,writeAssistants } from "../../test/leadwright-state-fixture.js";

const cleanup:(()=>void)[]=[];
afterEach(()=>{while(cleanup.length)cleanup.pop()?.();installCreatorChatRuntime(undefined);installChatRuntime(null);});
const draftId="11111111-2222-4333-8444-555555555555";
const workspaceId="22222222-3333-4444-8555-666666666666";
const roleId="33333333-4444-4555-8666-777777777777";
const setup={purpose:"organization",team:{brief:"Synthetic",roles:[{roleId,label:"Lead",purpose:"Work",approach:"reuse",assistantId:"marketing",needs:[]}],handoffs:[],openQuestions:[]}};

it("binds real organization turns to explicit current one-shot cards across reconnect and changed plan",async()=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),"creator-org-route-")));cleanup.push(()=>rmSync(root,{recursive:true,force:true}));
  const people={marketing:makeAssistant("marketing",{name:"Marketing Lead",communication:{enabled:true,recipients:[]}}),content:makeAssistant("content",{name:"Content Creator"})};writeAssistants(root,people);
  const workspace={id:workspaceId,directory:path.join(root,".skill-creator","workspaces",workspaceId),draft:"draft.json" as const};mkdirSync(workspace.directory,{recursive:true});
  const tasks=new CreatorWorkspaceTasks(root);const fake=harness();cleanup.push(()=>rmSync(fake.cwd,{recursive:true,force:true}));
  const deps={...fake.deps,getTask:(id:string)=>tasks.get(id),isCreatorTask:(id:string)=>!!tasks.get(id),isOrganizationCreatorTask:(id:string)=>tasks.isOrganization(id),organizationCreatorInput:(id:string,text:string)=>tasks.organizationInput(id,text)};
  fake.state.taskView="terminal";const manager=new ChatManager(deps);cleanup.push(()=>manager.killAll());
  const policy=resolveTrustedOrigins({WEBUI_TRUSTED_ORIGINS:"http://fixture.ts.net:3847"});installCreatorChatRuntime({manager,tasks,deps});
  installChatRuntime({isLive:id=>manager.isLive(id),endTask:(id,reason)=>manager.endTask(id,reason),originAllows:createChatOriginVerdict({policy,audit:()=>undefined})});
  let setupRevision=1;let currentSetup=setup;let draft:Record<string,unknown>={revision:0,messages:[],ready:false,costUsd:null};let updates=0;
  const run=vi.fn<typeof runLeadwrightOperatorCli>().mockImplementation(async(_root,args,options)=>{
    const request=options?.input?.creator as {action:string;setup?:typeof setup};
    if(args[0]==="state"){
      updates++;const change=options?.input?.change as {communication:{enabled:boolean;recipients:string[]}};people.marketing={...people.marketing,rev:people.marketing.rev+1,communication:change.communication};writeAssistants(root,people);
      return {kind:"ok",reply:{ok:true,id:"marketing",command:"state update",contractVersion:2}};
    }
    if(request.action==="setupRead"||request.action==="setupSave"){
      if(request.action==="setupSave"){currentSetup=request.setup!;setupRevision++;}
      return {kind:"ok",reply:{ok:true,command:"skill creator",contractVersion:2,creator:{draftId,setupRevision,setup:currentSetup}}};
    }
    if(request.action==="workspace")draft={...draft,workspace,revision:1};
    return {kind:"ok",reply:{ok:true,command:"skill creator",contractVersion:2,creator:draft}};
  });
  const app=new Hono();const {upgradeWebSocket,injectWebSocket}=createNodeWebSocket({app});
  registerSkillCreatorRoute(app,{leadsRoot:root,honoHost:"127.0.0.1",leadwrightCheckoutRoot:undefined,operatorGuard:createOperatorRouteGuard({policy,audit:()=>undefined}),runOperatorCli:run},upgradeWebSocket as never);
  const server=serve({fetch:app.fetch,port:0,hostname:"127.0.0.1"});injectWebSocket(server);if(!server.listening)await new Promise<void>(resolve=>server.once("listening",resolve));cleanup.push(()=>server.close());
  const port=(server.address() as AddressInfo).port;const origin="http://127.0.0.1:"+port;const endpoint="/api/org/skill-creator/chat";
  const headers={origin:"http://fixture.ts.net:3847","sec-fetch-site":"same-origin","content-type":"application/json"};
  const post=(url:string,body:object,extra:Record<string,string>={})=>fetch(origin+url,{method:"POST",headers:{...headers,...extra},body:JSON.stringify(body)});
  const opened=await post(endpoint,{revision:0,draftId,assistantSetup:true,organization:true});expect(opened.status).toBe(200);const id=creatorTaskId(workspace);expect((await opened.json()).id).toBe(id);expect(tasks.isOrganization(id)).toBe(true);
  const frames:ChatServerFrame[]=[];const socket=new WebSocket("ws://127.0.0.1:"+port+endpoint+"/"+id+"/ws",{headers});cleanup.push(()=>socket.terminate());socket.on("message",raw=>frames.push(JSON.parse(String(raw))));await vi.waitFor(()=>expect(frames.some(frame=>frame.type==="snapshot")).toBe(true));
  const answer=async(clientId:string)=>{
    const count=fake.children[0]?.sent.filter(frame=>frame.type==="user").length??0;
    socket.send(JSON.stringify({type:"send",clientId,text:"Please grant Content Creator only"}));
    await vi.waitFor(()=>expect(fake.children).toHaveLength(1));
    if(count===0)fake.children[0].line(initLine({session_id:workspace.id}));
    await vi.waitFor(()=>expect(fake.children[0].sent.filter(frame=>frame.type==="user")).toHaveLength(count+1));
    const user=fake.children[0].sent.filter(frame=>frame.type==="user").at(-1)!;
    expect(JSON.stringify(user)).toContain("Current organization data");
    fake.children[0].line({...user,isReplay:true});
    fake.children[0].line({type:"assistant",message:{id:clientId,content:[{type:"text",text:"Please review.\n```json\n"+JSON.stringify({suggestion:{kind:"communication",assistantId:"marketing",change:{add:["content"]}}})+"\n```"}]}});
    fake.children[0].line(resultLine());await vi.waitFor(()=>expect(manager.sessionOf(id)?.meta().status).toBe("idle"));
  };
  const summaryUrl=endpoint+"/"+id+"/summary",approvalUrl=endpoint+"/"+id+"/approval";
  await answer("first");const first=await post(summaryUrl,{});expect(first.status).toBe(200);const cookie=first.headers.get("set-cookie")!.split(";")[0];const initial=await first.json();expect(initial.organizationAction.status).toBe("pending");const cardId=initial.organizationAction.card.id;
  expect((await post(approvalUrl,{cardId,decision:"approve"})).status).toBe(403);
  expect((await post(approvalUrl,{cardId:"wrong",decision:"approve"},{cookie})).status).toBe(409);
  expect(updates).toBe(0);
  const plan=await post("/api/org/skill-creator",{action:"setupSave",draftId,setupRevision,setup:{...setup,team:{...setup.team,brief:"Revised"}}});expect(plan.status).toBe(200);
  const stale=await post(approvalUrl,{cardId,decision:"approve"},{cookie});expect(await stale.json()).toMatchObject({status:"stale"});expect(updates).toBe(0);
  expect(await(await post(summaryUrl,{},{cookie})).json()).toMatchObject({organizationAction:{status:"stale"}});
  await answer("second");const next=await(await post(summaryUrl,{},{cookie})).json();expect(next.organizationAction.status).toBe("pending");const nextCard=next.organizationAction.card.id;expect(nextCard).not.toBe(cardId);
  expect(await(await post(approvalUrl,{cardId:nextCard,decision:"approve"},{cookie})).json()).toMatchObject({status:"applied"});expect(updates).toBe(1);
  expect((await post(approvalUrl,{cardId:nextCard,decision:"approve"},{cookie})).status).toBe(409);
  expect(await(await post(summaryUrl,{},{cookie})).json()).toMatchObject({organizationAction:{status:"applied"}});
  expect(people.marketing.communication).toEqual({enabled:true,recipients:["content"]});
});
