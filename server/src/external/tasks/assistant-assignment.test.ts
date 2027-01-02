import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { registerTasksCreate } from "./create.js";
import { registerTasksPatch } from "./patch.js";
import { inMemoryDeps, STORE_PATH } from "../_routes-edit-fields-harness.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { mergeRow } from "../../core/sdk-sessions-merge.js";
let root:string,store:SdkSessionsStore,app:Hono;
let memory:ReturnType<typeof inMemoryDeps>;
beforeEach(async()=>{
  root=mkdtempSync(path.join(tmpdir(),"board-assignment-"));
  writeLeadwrightState(root,leadwrightStateDoc({designer:makeAssistant("designer"),writer:makeAssistant("writer")}));
  memory=inMemoryDeps();store=new SdkSessionsStore(STORE_PATH,memory);await store.load();app=new Hono();
  const deps={store,leadsRoot:root,ptyManager:{get:()=>undefined},operatorGuard:async(c:import("hono").Context,next:import("hono").Next)=>c.req.header("x-synthetic-operator")?next():c.json({error:"operator_route_refused"},403)};
  registerTasksCreate(app,deps);registerTasksPatch(app,deps);
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
const request=(method:string,route:string,body:Record<string,unknown>,operator=true)=>app.request(`/api/external/tasks${route}`,{method,headers:{"content-type":"application/json",...(operator?{"x-synthetic-operator":"1"}:{})},body:JSON.stringify(body)});
describe("explicit Board assignment",()=>{
  it("marks new operator assignments, preserves the token on material edits and reload, and rotates only on reassignment",async()=>{
    const response=await request("POST","",{title:"Synthetic review",cwd:"/tmp",domain:"designer",assignAssistant:true});
    expect(response.status).toBe(200);const {task}=await response.json();
    expect(task.assistantAssignmentId).toMatch(/^[a-f0-9-]{36}$/);
    const changed=await request("PATCH",`/${task.taskId}`,{description:"More specific brief"});expect(changed.status).toBe(200);
    expect((await changed.json()).task.assistantAssignmentId).toBe(task.assistantAssignmentId);
    const reload=new SdkSessionsStore(STORE_PATH,memory);await reload.load();expect(reload.get(task.taskId)?.assistantAssignmentId).toBe(task.assistantAssignmentId);
    const reassigned=await request("PATCH",`/${task.taskId}`,{domain:"writer",assignAssistant:true});expect(reassigned.status).toBe(200);
    const newToken=(await reassigned.json()).task.assistantAssignmentId;expect(newToken).not.toBe(task.assistantAssignmentId);
    const retry=await request("PATCH",`/${task.taskId}`,{domain:"writer",assignAssistant:true});expect(retry.status).toBe(200);expect((await retry.json()).task.assistantAssignmentId).toBe(newToken);
    const cleared=await request("PATCH",`/${task.taskId}`,{domain:""});expect(cleared.status).toBe(200);expect((await cleared.json()).task.assistantAssignmentId).toBeUndefined();
  });
  it("leaves legacy or generic tasks unmarked and refuses untrusted or unsupported assignments",async()=>{
    const legacy=await request("POST","",{title:"Old task",cwd:"/tmp",domain:"designer",assistantAssignmentId:"11111111-1111-4111-8111-111111111111"},false);expect(legacy.status).toBe(200);expect((await legacy.json()).task.assistantAssignmentId).toBeUndefined();
    expect((await request("POST","",{title:"No authority",cwd:"/tmp",domain:"designer",assignAssistant:true},false)).status).toBe(403);
    expect((await request("POST","",{title:"Unknown",cwd:"/tmp",domain:"unknown",assignAssistant:true})).status).toBe(400);
    expect((await request("POST","",{title:"Codex",cwd:"/tmp",domain:"designer",runtime:"codex",assignAssistant:true})).status).toBe(400);
  });
  it("does not leave an automatic assignment pending in memory after a failed write",async()=>{
    const write=memory.writeFile;
    memory.writeFile=async()=>{throw new Error("Synthetic write failure");};
    const failed=await request("POST","",{title:"Not saved",cwd:"/tmp",domain:"designer",assignAssistant:true});
    expect(failed.status).toBe(500);
    expect(store.list().every(row=>row.assistantAssignmentId===undefined)).toBe(true);
    memory.writeFile=write;
    await store.persist();
    const reload=new SdkSessionsStore(STORE_PATH,memory);
    await reload.load();
    expect(reload.list().every(row=>row.assistantAssignmentId===undefined)).toBe(true);
  });
  it("keeps concurrent domain and token changes together",()=>{
    const base=store.create({title:"Task",cwd:"/tmp",domain:"designer"});
    const disk={...base,domain:"writer",assistantAssignmentId:"11111111-1111-4111-8111-111111111111"};
    expect(mergeRow(base,{...base,title:"New title"},disk)).toMatchObject({domain:"writer",assistantAssignmentId:disk.assistantAssignmentId,title:"New title"});
    expect(mergeRow(base,{...base,domain:undefined},disk).assistantAssignmentId).toBeUndefined();
  });
});
