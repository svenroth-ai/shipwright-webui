/** Actual Leadwright binary and actual Hono socket, with a private disposable world and no Claude binary on PATH. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
    ws.send(JSON.stringify({type:"send",clientId:"c-probe",text:"Synthetic test only"}));
    await vi.waitFor(()=>expect(frames.some(frame=>frame.type==="status" && frame.meta.creatorNeedsRefresh && frame.meta.status==="idle")).toBe(true),{timeout:20_000});
    expect(frames.some(frame=>frame.type==="item_added" && frame.item.kind==="user")).toBe(false);
    const unchanged=await post(endpoint,{action:"read"}); expect(await unchanged.json()).toMatchObject({revision:0,messages:[],ready:false});
  } finally {
    while(cleanup.length) cleanup.pop()?.();
    for(const key of keys) { const value=prior[key]; if(value===undefined) delete process.env[key]; else process.env[key]=value; }
    rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:50});
  }
},60_000);
