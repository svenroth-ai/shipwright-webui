/** Real Leadwright setup and workspace through the WebUI, with a synthetic chat child. */
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { createNodeWebSocket } from "@hono/node-ws";
import { expect, it } from "vitest";
import { registerSkillCreatorRoute } from "../org-skill-creator.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { CreatorWorkspaceTasks, installCreatorChatRuntime } from "../../chat/creator-workspace.js";
import { ChatManager } from "../../chat/chat-manager.js";
import { createChatOriginVerdict } from "../../chat/chat-guard.js";
import { installChatRuntime } from "../../chat/chat-registry.js";
import { harness } from "../../chat/chat-test-deps.js";

const checkout = process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT;
const cli = checkout ? path.join(checkout,"bin","leadwright.mjs") : undefined;
const live = cli !== undefined && existsSync(cli);

// @covers FR-01.84
it.skipIf(!live)("creates and verifies all three genuine native CLI workspaces, including 25 approved synthetic learnings", async () => {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(),"native-creator-cli-")));
  const root = path.join(base,"leads"), home = path.join(base,"home"), skills = path.join(base,"skills");
  const project = path.join(base,"project"), config = path.join(root,"daemon-config.json");
  const thread = "12345678-1234-4123-8123-123456789abc";
  const time = new Date().toISOString(), pointer = thread + ":" + time + ":4";
  const text = "Keep decisions visible in a weekly report.";
  const observations = path.join(root, "planner", "observations");
  const transcript = path.join(home, ".claude", "projects", "synthetic-project");
  const skill = path.join(skills, "content-planner");
  const library = path.join(home, ".claude", "skills", "writing-guide");
  for (const dir of [observations, transcript, project, skill, path.join(library,"references")]) mkdirSync(dir,{recursive:true});
  writeFileSync(path.join(skill,"SKILL.md"),"# Content planner\n\nPlan the week.\n");
  writeFileSync(path.join(library,"SKILL.md"),"# Writing guide\n\nUse plain language.\n");
  writeFileSync(path.join(library,"references","style.md"),"AURORA-372");
  writeFileSync(path.join(transcript,thread+".jsonl"),"\n\n\n"+JSON.stringify({type:"user",cwd:project,timestamp:time,origin:{kind:"human"},message:{content:text}})+"\n");
  writeFileSync(path.join(observations,thread+".jsonl"),JSON.stringify({session:thread,time,n:4,text})+"\n");
  const rows: string[] = [], audit: object[] = [];
  for (let i=1;i<=25;i++) {
    const key = "learning.rule-"+i;
    const line = "- 2026-12-01 [importance=3 source=operator scope=lead]: Report decision " + i + ". → decision_log.md ADR-" + String(i).padStart(4,"0") + " ("+key+")";
    rows.push(line);
    const entry = (kind: string, data: object) => ({kind,ts:time,lead_id:"planner",parent_lead_id:null,data});
    audit.push(entry("cli_write",{command:"learning propose",outcome:"applied",records:{decision:key},detail:{source:pointer}}),
      entry("decision_countersigned",{decisionKey:key,edit:"unchanged"}),
      entry("learning_promoted",{decisionKey:key,target:"learnings.md",line}));
  }
  writeFileSync(path.join(root,"planner","learnings.md"),rows.join("\n")+"\n");
  writeFileSync(path.join(root,"planner","audit.jsonl"),audit.map(row=>JSON.stringify(row)).join("\n")+"\n");
  writeLeadwrightState(root,leadwrightStateDoc({planner:makeAssistant("planner",{
    skill:"content-planner", readRoots:[project], watcherFocus:"Make decisions easy to find.", budget:{window:"rolling-7d",usd:null},
  })}));
  const sdkSessionsPath = path.join(base,"sdk-sessions.json");
  writeFileSync(sdkSessionsPath,JSON.stringify({schemaVersion:4,sessions:{}}));
  writeFileSync(config,JSON.stringify({leadsRoot:root,sdkSessionsPath,webuiBaseUrl:"http://127.0.0.1:9",secretsDir:path.join(base,"secrets"),
    skillRoots:[skills],readableProjects:[project],localOnly:true,syncRoots:[]}));
  const canonical = ["LEADWRIGHT_LEADS_ROOT","LEADWRIGHT_DAEMON_CONFIG","HOME","USERPROFILE","PATH","CLAUDE_CONFIG_DIR"];
  const keys = [...new Set([...canonical,...Object.keys(process.env).filter(key=>canonical.includes(key.toUpperCase()))])];
  const prior = Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  const fake = harness();
  const tasks = new CreatorWorkspaceTasks(root), deps = {...fake.deps,getTask:(id:string)=>tasks.get(id),isCreatorTask:(id:string)=>!!tasks.get(id)};
  const manager = new ChatManager(deps);
  try {
    for (const key of keys) delete process.env[key];
    Object.assign(process.env,{LEADWRIGHT_LEADS_ROOT:root,LEADWRIGHT_DAEMON_CONFIG:config,HOME:home,USERPROFILE:home,PATH:home});
    execFileSync(process.execPath,[cli!,"secrets","init","--config",config],{windowsHide:true,stdio:"pipe"});
    const policy = resolveTrustedOrigins({WEBUI_TRUSTED_ORIGINS:"http://fixture.ts.net:3847"});
    const app=new Hono(); const {upgradeWebSocket}=createNodeWebSocket({app});
    installCreatorChatRuntime({manager,tasks,deps});
    installChatRuntime({isLive: id=>manager.isLive(id), endTask:(id,reason)=>manager.endTask(id,reason),originAllows:createChatOriginVerdict({policy,audit:()=>undefined})});
    registerSkillCreatorRoute(app,{leadsRoot:root,leadwrightCheckoutRoot:checkout,honoHost:"127.0.0.1",
      operatorGuard:createOperatorRouteGuard({policy,audit:()=>undefined})},upgradeWebSocket as never);
    const headers={origin:"http://fixture.ts.net:3847","content-type":"application/json"};
    const post=(endpoint:string,body:object)=>app.request(endpoint,{method:"POST",headers,body:JSON.stringify(body)});
    const endpoint="/api/org/skill-creator";
    const read = async () => (await (await post(endpoint,{action:"read"})).json()) as {revision:number};
    const source = {assistantId:"planner",learnings:rows.map((row,i)=>({line:i+1,hash:createHash("sha256").update(row).digest("hex").slice(0,16)}))};
    const missing = await post(endpoint+"/chat",{revision:0,source:{assistantId:"missing",learnings:source.learnings}});
    expect(missing.status).not.toBe(200);
    for (const selection of [{},{base:skill},{source}]) {
      const revision=(await read()).revision;
      const opened=await post(endpoint+"/chat",{revision,...selection});
      const body=await opened.json() as {id:string;draft:{revision:number;workspace:{id:string;directory:string}}};
      expect(opened.status,JSON.stringify(body).slice(0,400)).toBe(200);
      const workspace=body.draft.workspace;
      expect(workspace.directory).toBe(path.join(root,".skill-creator","workspaces",workspace.id));
      const context=JSON.parse(readFileSync(path.join(workspace.directory,"context.json"),"utf8"));
      if ("source" in selection) expect(context.learnings).toHaveLength(25);
      if ("base" in selection) expect(JSON.stringify(context)).toContain("Plan the week.");
      if (!("source" in selection) && !("base" in selection)) {
        const attached=await post(endpoint,{action:"attach",revision:body.draft.revision,workspaceId:workspace.id,
          librarySkill:{name:"writing-guide",references:["references/style.md"]}});
        expect(attached.status).toBe(200);
        expect(readFileSync(path.join(workspace.directory,"library.json"),"utf8")).toContain("AURORA-372");
      }
      const current=await read();
      const reopened=await post(endpoint+"/chat",{revision:current.revision,...selection,resume:true});
      expect(reopened.status).toBe(200);
      expect((await reopened.json() as {id:string}).id).toBe(body.id);
      expect((await post(endpoint,{action:"discard",revision:(await read()).revision})).status).toBe(200);
    }
    // The built-in creator opens isolated drafts through the same native route before the first assistant.
    writeLeadwrightState(root,leadwrightStateDoc({}));
    const first = randomUUID(), second = randomUUID();
    for(const [draftId,name] of [[first,"Synthetic PO"],[second,"Synthetic designer"]]) {
      const saved = await post(endpoint,{action:"setupSave",draftId,setupRevision:0,setup:{name,purpose:"Synthetic exercise",stage:"watches"}});
      expect(saved.status).toBe(200);
      const opened=await post(endpoint+"/chat",{revision:0,draftId,assistantSetup:true});
      expect(opened.status).toBe(200);
      const value=await opened.json() as {id:string;draft:{workspace:{id:string}}};
      expect(value.draft.workspace.id).toBeTruthy();
    }
    const listed=await post(endpoint,{action:"listDrafts"});
    expect(listed.status).toBe(200);
    const drafts=(await listed.json() as {drafts:{draftId:string|null;workspaceId?:string}[]}).drafts;
    expect(drafts.filter(entry=>entry.draftId===first||entry.draftId===second)).toHaveLength(2);
    expect(new Set(drafts.filter(entry=>entry.draftId===first||entry.draftId===second).map(entry=>entry.workspaceId)).size).toBe(2);
    const reopened=await post(endpoint,{action:"setupRead",draftId:first});
    expect(await reopened.json()).toMatchObject({draftId:first,setupRevision:1,setup:{name:"Synthetic PO"}});
    expect((await post(endpoint,{action:"setupSave",draftId:first,setupRevision:0,setup:{name:"Stale"}})).status).not.toBe(200);
    expect(fake.children).toHaveLength(0);
  } finally {
    manager.killAll(); installChatRuntime(null); installCreatorChatRuntime(undefined);
    for (const key of keys) {const value=prior[key];if(value===undefined) delete process.env[key];else process.env[key]=value;}
    rmSync(fake.cwd,{recursive:true,force:true});
    rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:50});
  }
},180_000);
