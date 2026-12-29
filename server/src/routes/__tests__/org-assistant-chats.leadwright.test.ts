import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { AssistantConversationRuntime } from "../../chat/assistant-conversation.js";
import { ChatManager } from "../../chat/chat-manager.js";
import { harness } from "../../chat/chat-test-deps.js";
import { initLine, resultLine } from "../../chat/chat-fake-child.js";
const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
const cli = checkout && path.join(checkout,"bin","leadwright.mjs");
// @covers FR-01.88
it.skipIf(!cli || !existsSync(cli))("persists two direct turns through the real CLI without creating a task or replaying either turn",async()=>{
  const base=realpathSync(mkdtempSync(path.join(os.tmpdir(),"assistant-chat-cli-")));
  const root=path.join(base,"leads"),home=path.join(base,"home"),skills=path.join(base,"skills"),project=path.join(base,"project");
  const config=path.join(root,"daemon-config.json"),sdkSessionsPath=path.join(base,"sdk-sessions.json");
  for(const dir of [path.join(root,"designer"),home,path.join(skills,"design"),project]) mkdirSync(dir,{recursive:true});
  writeFileSync(path.join(skills,"design","SKILL.md"),"# Design assistant\n\nAdvise on synthetic design.\n");
  writeLeadwrightState(root,leadwrightStateDoc({designer:makeAssistant("designer",{skill:"design",readRoots:[project],budget:{window:"rolling-7d",usd:null}})}));
  writeFileSync(sdkSessionsPath,JSON.stringify({schemaVersion:4,sessions:{}}));
  writeFileSync(config,JSON.stringify({leadsRoot:root,sdkSessionsPath,webuiBaseUrl:"http://127.0.0.1:9",secretsDir:path.join(base,"secrets"),skillRoots:[skills],readableProjects:[project],localOnly:true,syncRoots:[]}));
  const keys=["LEADWRIGHT_LEADS_ROOT","LEADWRIGHT_DAEMON_CONFIG","HOME","USERPROFILE","CLAUDE_CONFIG_DIR"];
  const prior=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  const fake=harness();
  let manager!:ChatManager;
  const runtime=new AssistantConversationRuntime({leadsRoot:root,leadwrightCheckoutRoot:checkout,holder:async()=>false,isLive:key=>manager.isLive(key),attached:key=>(manager.sessionOf(key)?.listenerCount??0)>0});
  manager=new ChatManager({...fake.deps,assistantConversations:runtime});
  try{
    Object.assign(process.env,{LEADWRIGHT_LEADS_ROOT:root,LEADWRIGHT_DAEMON_CONFIG:config,HOME:home,USERPROFILE:home,CLAUDE_CONFIG_DIR:path.join(home,".claude")});
    execFileSync(process.execPath,[cli!,"secrets","init","--config",config],{windowsHide:true,stdio:"pipe"});
    const id=randomUUID(),turn=randomUUID();
    const key=await runtime.bind(id,{assistantId:"designer"});
    const attachment=await manager.attachWhenReady(key,()=>undefined);
    expect(fake.children).toHaveLength(0);
    const send=(clientId:string,text:string)=>manager.handle(key,{type:"send",text,clientId},attachment.session);
    expect(await send(turn,"Synthetic brief")).toBeNull();
    expect(fake.children).toHaveLength(1);
    const launch=fake.calls[0].argv;
    expect(launch).toContain("--strict-mcp-config");
    expect(launch).not.toContain("--add-dir");
    const sessionId=launch[launch.indexOf("--session-id")+1];
    fake.children[0].line(initLine({session_id:sessionId,permissionMode:"dontAsk"}));
    fake.children[0].line(resultLine({result:"Synthetic response",total_cost_usd:0.03}));
    await expect.poll(()=>manager.sessionOf(key)?.meta().status,{timeout:25000}).toBe("idle");
    expect(manager.isLive(key)).toBe(true);
    const result=await runtime.invoke({action:"read",conversationId:id});
    expect(result.kind).toBe("ok");
    if(result.kind==="ok") expect(result.reply.chat).toMatchObject({turns:[{turnId:turn,status:"completed",reply:"Synthetic response"}]});
    expect(await send(turn,"Synthetic brief")).toBeNull();
    expect(fake.children).toHaveLength(1);
    expect(await send(randomUUID(),"Follow-up")).toBeNull();
    expect(fake.children).toHaveLength(1);
    fake.children[0].line(resultLine({result:"Second synthetic response",total_cost_usd:0.05}));
    await expect.poll(()=>manager.sessionOf(key)?.meta().status,{timeout:25000}).toBe("idle");
    expect(fake.children[0].sent).toHaveLength(2);
    manager.endTask(key,"stopped");
    expect(manager.isLive(key)).toBe(false);
    attachment();
    expect(fake.tasks.size).toBe(1);
    expect(fake.launched).toEqual([]);
  }finally{
    manager.killAll();
    for(const key of keys){const value=prior[key];if(value===undefined) delete process.env[key];else process.env[key]=value;}
    rmSync(fake.cwd,{recursive:true,force:true});
    rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:50});
  }
},90000);
