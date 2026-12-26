/** Actual Leadwright binary and actual Hono socket, with a private disposable world and no Claude binary on PATH. */
import { execFileSync } from "node:child_process";
import { chmodSync, readFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import WebSocket from "ws";
import { expect, it, vi } from "vitest";
import { registerSkillCreatorRoute } from "../org-skill-creator.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import type { ChatServerFrame } from "../../chat/chat-types.js";

const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
const cli = checkout ? path.join(checkout,"bin","leadwright.mjs") : undefined;
const live = cli !== undefined && existsSync(cli);

// @covers FR-01.84
it.skipIf(!live)("opens the genuine native CLI through the WebUI and refuses an unknown source without any provider", async () => {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(),"native-chat-cli-")));
  const root = path.join(base,"leads"), home = path.join(base,"home"), skills = path.join(base,"skills");
  const config = path.join(root,"daemon-config.json");
  mkdirSync(home); mkdirSync(skills);
  writeLeadwrightState(root,leadwrightStateDoc({planner:makeAssistant("planner")}));
  writeFileSync(config,JSON.stringify({leadsRoot:root,webuiBaseUrl:"http://127.0.0.1:9",secretsDir:path.join(base,"secrets"),skillRoots:[skills],readableProjects:[],localOnly:true,syncRoots:[]}));
  const canonical = ["LEADWRIGHT_LEADS_ROOT","LEADWRIGHT_DAEMON_CONFIG","HOME","USERPROFILE","PATH"];
  const keys = [...new Set([...canonical, ...Object.keys(process.env).filter(key => canonical.includes(key.toUpperCase()))])];
  const prior = Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  const cleanup: (() => void)[]=[];
  try {
    for (const key of keys) delete process.env[key];
    Object.assign(process.env,{LEADWRIGHT_LEADS_ROOT:root,LEADWRIGHT_DAEMON_CONFIG:config,HOME:home,USERPROFILE:home,PATH:home});
    execFileSync(process.execPath,[cli!,"secrets","init","--config",config],{windowsHide:true,stdio:"pipe"});
    const app=new Hono(); const {upgradeWebSocket,injectWebSocket}=createNodeWebSocket({app});
    registerSkillCreatorRoute(app,{leadsRoot:root,leadwrightCheckoutRoot:checkout,honoHost:"127.0.0.1",operatorGuard:createOperatorRouteGuard({policy:resolveTrustedOrigins({}),audit:()=>undefined})},upgradeWebSocket as never);
    const server=serve({fetch:app.fetch,port:0,hostname:"127.0.0.1"}); injectWebSocket(server);
    cleanup.push(()=>server.close()); await new Promise<void>(resolve=>server.once("listening",resolve));
    const port=(server.address() as AddressInfo).port;
    const headers={origin:"http://localhost:5173","sec-fetch-site":"same-origin","content-type":"application/json"};
    const post=(endpoint:string,body:object)=>fetch(`http://127.0.0.1:${port}${endpoint}`,{method:"POST",headers,body:JSON.stringify(body)});
    const endpoint="/api/org/skill-creator";
    const read=await post(endpoint,{action:"read"}); expect(read.status).toBe(200); expect(await read.json()).toMatchObject({revision:0,messages:[],ready:false});
    const opened=await post(`${endpoint}/chat`,{revision:0,source:{assistantId:"missing-assistant",learnings:[{line:1,hash:"a".repeat(16)}]}});
    expect(opened.status).toBe(200); const {id}=await opened.json() as {id:string};
    const frames: ChatServerFrame[]=[]; const ws=new WebSocket(`ws://127.0.0.1:${port}${endpoint}/chat/${id}/ws`,{headers}); cleanup.push(()=>ws.terminate());
    ws.on("message",data=>frames.push(JSON.parse(String(data))));
    await vi.waitFor(()=>expect(frames.some(frame=>frame.type==="snapshot")).toBe(true),{timeout:15_000});
    ws.send(JSON.stringify({type:"send",clientId:"c-probe",text:"Synthetic test only",creator:{revision:0}}));
    await vi.waitFor(()=>expect(frames.some(frame=>frame.type==="status" && frame.meta.creatorNeedsRefresh && frame.meta.status==="idle")).toBe(true),{timeout:20_000});
    expect(frames.some(frame=>frame.type==="item_added" && frame.item.kind==="user")).toBe(false);
    const unchanged=await post(endpoint,{action:"read"}); expect(await unchanged.json()).toMatchObject({revision:0,messages:[],ready:false});
  } finally {
    while(cleanup.length) cleanup.pop()?.();
    for(const key of keys) { const value=prior[key]; if(value===undefined) delete process.env[key]; else process.env[key]=value; }
    rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:50});
  }
},60_000);

// This executable is a deterministic synthetic model, not the operator's Claude CLI.
function installSyntheticClaude(home: string) {
  const log = path.join(home, "synthetic-turns.jsonl");
  if (process.platform !== "win32") {
    const executable = path.join(home, "claude");
    writeFileSync(executable, `#!${process.execPath}
const fs=require('node:fs'),rl=require('node:readline').createInterface({input:process.stdin});
const args=process.argv.slice(2),id=args[args.indexOf(args.includes('--resume')?'--resume':'--session-id')+1];
let count=0;rl.on('line',()=>{count++;fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({pid:process.pid,count})+String.fromCharCode(10));
console.log(JSON.stringify({type:'result',session_id:id,total_cost_usd:count*0.01,structured_output:{message:count===1?'Who reads the report?':'The scope is weekly reporting.',summary:{intent:'Weekly reporting',capabilities:['Summarise decisions'],openQuestions:count===1?['Who reads the report?']:[]},...(count===2?{publicTopic:'Accessible reporting forms'}:{})}}));});`);
    chmodSync(executable, 0o700);
  } else {
    const compiler = path.join(process.env.SystemRoot ?? "C:/Windows", "Microsoft.NET/Framework64/v4.0.30319/csc.exe");
    const source = path.join(home, "stub.cs");
    const executable = path.join(home, "claude.exe");
    writeFileSync(source, `using System; using System.IO; using System.Diagnostics; using System.Web.Script.Serialization;
public static class Stub { public static void Main(string[] args) {
  var json = new JavaScriptSerializer(); var id = args[Array.IndexOf(args, Array.IndexOf(args,"--resume")>=0?"--resume":"--session-id")+1]; int count=0;
  while(Console.ReadLine()!=null){ count++; File.AppendAllText(${JSON.stringify(log)},json.Serialize(new {pid=Process.GetCurrentProcess().Id,count=count})+Environment.NewLine);
    var output = new System.Collections.Generic.Dictionary<string,object>(); output["message"]=count==1?"Who reads the report?":"The scope is weekly reporting."; output["summary"]=new {intent="Weekly reporting",capabilities=new []{"Summarise decisions"},openQuestions=count==1?new []{"Who reads the report?"}:new string[0]}; if(count==2) output["publicTopic"]="Accessible reporting forms"; Console.WriteLine(json.Serialize(new {type="result",session_id=id,total_cost_usd=count*0.01,structured_output=output}));
  }
}}`);
    execFileSync(compiler, ["/nologo", "/target:exe", "/r:System.Web.Extensions.dll", `/out:${executable}`, source], { windowsHide:true,stdio:"pipe" });
  }
  return log;
}
const hasCompiler = process.platform !== "win32" || existsSync(path.join(process.env.SystemRoot ?? "C:/Windows", "Microsoft.NET/Framework64/v4.0.30319/csc.exe"));

// @covers FR-01.84
it.skipIf(!live || !hasCompiler)("keeps two successful synthetic model turns on the same real Leadwright and Claude bridge processes", async () => {
  const base=realpathSync(mkdtempSync(path.join(tmpdir(),"natural-chat-paired-")));
  const root=path.join(base,"leads"),home=path.join(base,"home"),skills=path.join(base,"skills"),config=path.join(root,"daemon-config.json");
  mkdirSync(home);mkdirSync(skills);
  writeLeadwrightState(root,leadwrightStateDoc({planner:makeAssistant("planner")}));
  writeFileSync(config,JSON.stringify({leadsRoot:root,webuiBaseUrl:"http://127.0.0.1:9",secretsDir:path.join(base,"secrets"),skillRoots:[skills],readableProjects:[],localOnly:true,syncRoots:[]}));
  const log=installSyntheticClaude(home);
  const canonical=["LEADWRIGHT_LEADS_ROOT","LEADWRIGHT_DAEMON_CONFIG","HOME","USERPROFILE","PATH","CLAUDE_CONFIG_DIR"];
  const keys=[...new Set([...canonical,...Object.keys(process.env).filter(key=>canonical.includes(key.toUpperCase()))])];
  const prior=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  const cleanup:(()=>void)[]=[];
  let discard:(()=>Promise<unknown>)|undefined;
  try {
    for(const key of keys) delete process.env[key];
    Object.assign(process.env,{LEADWRIGHT_LEADS_ROOT:root,LEADWRIGHT_DAEMON_CONFIG:config,HOME:home,USERPROFILE:home,PATH:home,CLAUDE_CONFIG_DIR:path.join(home,".claude")});
    execFileSync(process.execPath,[cli!,"secrets","init","--config",config],{windowsHide:true,stdio:"pipe"});
    const app=new Hono(); const {upgradeWebSocket,injectWebSocket}=createNodeWebSocket({app});
    registerSkillCreatorRoute(app,{leadsRoot:root,leadwrightCheckoutRoot:checkout,honoHost:"127.0.0.1",operatorGuard:createOperatorRouteGuard({policy:resolveTrustedOrigins({}),audit:()=>undefined})},upgradeWebSocket as never);
    const server=serve({fetch:app.fetch,port:0,hostname:"127.0.0.1"}); injectWebSocket(server);
    cleanup.push(()=>server.close()); await new Promise<void>(resolve=>server.once("listening",resolve));
    const port=(server.address() as AddressInfo).port, endpoint="/api/org/skill-creator";
    const headers={origin:"http://localhost:5173","sec-fetch-site":"same-origin","content-type":"application/json"};
    const post=(url:string,body:object)=>fetch(`http://127.0.0.1:${port}${url}`,{method:"POST",headers,body:JSON.stringify(body)});
    discard=async()=>{const current=await (await post(endpoint,{action:"read"})).json() as {revision:number};return post(endpoint,{action:"discard",revision:current.revision});};
    const opened=await post(`${endpoint}/chat`,{revision:0});expect(opened.status).toBe(200); const {id}=await opened.json() as {id:string};
    const connect=async()=>{const frames:ChatServerFrame[]=[];const ws=new WebSocket(`ws://127.0.0.1:${port}${endpoint}/chat/${id}/ws`,{headers});cleanup.push(()=>ws.terminate());ws.on("message",value=>frames.push(JSON.parse(String(value))));await vi.waitFor(()=>expect(frames.some(frame=>frame.type==="snapshot")).toBe(true),{timeout:15000});return {frames,ws};};
    const first=await connect();first.ws.send(JSON.stringify({type:"send",clientId:"first",text:"Discuss a weekly reporting skill",creator:{revision:0}}));
    await vi.waitFor(()=>expect(first.frames.some(f=>f.type==="snapshot"&&f.items.some(i=>i.kind==="assistant_text"&&i.text==="Who reads the report?"))).toBe(true),{timeout:30000});
    const before=await (await post(endpoint,{action:"read"})).json();expect(before).toMatchObject({revision:1,ready:false,summary:{intent:"Weekly reporting",openQuestions:["Who reads the report?"]}});
    first.ws.terminate();
    const second=await connect();second.ws.send(JSON.stringify({type:"send",clientId:"second",text:"The project team",creator:{revision:1}}));
    await vi.waitFor(()=>expect(second.frames.some(f=>f.type==="snapshot"&&f.items.some(i=>i.kind==="assistant_text"&&i.text==="The scope is weekly reporting."))).toBe(true),{timeout:30000});
    const after=await (await post(endpoint,{action:"read"})).json();expect(after).toMatchObject({revision:2,ready:false,summary:{intent:"Weekly reporting",openQuestions:[]},costUsd:0.01});
    expect(after.pendingAction).toEqual({kind:"research",topic:"Accessible reporting forms",revision:2});
    second.ws.send(JSON.stringify({type:"send",clientId:"decline",text:"Nein, danke.",creator:{revision:2}}));
    await vi.waitFor(()=>expect(second.frames.some(f=>f.type==="status"&&f.meta.creatorRevision===3&&f.meta.status==="idle")).toBe(true),{timeout:30000});
    const declined=await (await post(endpoint,{action:"read"})).json();
    expect(declined).toMatchObject({revision:3,ready:false,outcome:"declined"});
    expect(declined.pendingAction).toBeUndefined();
    const rows=readFileSync(log,"utf8").trim().split(/\r?\n/).map(line=>JSON.parse(line) as {pid:number;count:number});
    expect(rows).toEqual([{pid:rows[0]?.pid,count:1},{pid:rows[0]?.pid,count:2}]);
    expect((await discard() as Response).status).toBe(200);discard=undefined;
  } finally {
    if(discard) await discard().catch(()=>undefined);
    while(cleanup.length)cleanup.pop()?.();
    for(const key of keys){const value=prior[key];if(value===undefined)delete process.env[key];else process.env[key]=value;}
    rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:50});
  }
},100_000);
