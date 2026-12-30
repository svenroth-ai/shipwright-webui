import { describe, expect, it, vi, afterEach } from "vitest";
import { mkdtemp, readFile, rm, writeFile, link, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { createDictationRoutes, prepareDictation } from "./dictation.js";
import { defaults, finishText, revision, settingsOf } from "../core/dictation.js";
import { cloudProvider } from "../core/dictation-cloud.js";
import { localProvider } from "../core/dictation-local.js";

const temp:string[]=[];
afterEach(async()=>{for(const path of temp.splice(0)) await rm(path,{recursive:true,force:true});});
const prefs="/api/settings/dictation";
const enabled={...defaults,enabled:true};
async function fixture(){
  const dir=await mkdtemp(join(tmpdir(),"dictation-test-"));
  temp.push(dir);
  const fake=()=>({issue:vi.fn(async():Promise<string|null>=>null),transcribe:vi.fn(async()=>"Größe")});
  const local=fake(),openai=fake();
  const app=createDictationRoutes(dir,{local,openai});
  const put=(s:unknown)=>app.request(prefs,{method:"PUT",body:JSON.stringify(s)});
  const post=(token=revision(enabled),type="audio/webm;codecs=opus",size="5")=>app.request("/api/dictation",{
    method:"POST",headers:{"x-dictation-revision":token,"content-type":type,"content-length":size},body:"audio",
  });
  return {app,dir,put,post,local,openai};
}
describe("dictation",()=>{
  it("shares readiness reads, keeps them out of active inference and distinguishes busy from stale",async()=>{
    const {app,put,local,post}=await fixture();
    await put(enabled);
    local.issue.mockClear();
    let finish!:()=>void;
    local.transcribe.mockImplementationOnce(()=>new Promise<string>(resolve=>{finish=()=>resolve("done");}));
    const recording=post();
    await vi.waitFor(()=>expect(local.transcribe).toHaveBeenCalledOnce());
    const read=app.request(prefs);
    expect((await post()).status).toBe(429);
    expect(local.issue).toHaveBeenCalledOnce();
    let ready!:()=>void;
    local.issue.mockImplementationOnce(()=>new Promise<null>(resolve=>{ready=()=>resolve(null);}));
    finish();
    expect((await recording).status).toBe(200);
    await vi.waitFor(()=>expect(local.issue).toHaveBeenCalledTimes(2));
    const second=app.request(prefs);
    expect((await put(enabled)).status).toBe(429);
    expect((await app.request("/api/dictation/compare",{method:"POST"})).status).toBe(429);
    ready();
    for(const result of await Promise.all([read,second])) expect(await result.json()).toMatchObject({data:{ready:true}});
    expect(local.issue).toHaveBeenCalledTimes(2);
    expect((await post("stale")).status).toBe(409);
    expect((await post()).status).toBe(200);
  });
  it("removes the server key and gates preference reads and recordings",async()=>{
    const {dir}=await fixture();
    const app=new Hono();
    const env={SHIPWRIGHT_DICTATION_OPENAI_KEY:"test-only"};
    prepareDictation(env)(app,dir,{isAllowed:()=>false} as never);
    expect(env).toEqual({});
    for(const [path,method] of [[prefs,"GET"],[prefs,"PUT"],["/api/dictation","POST"],["/api/dictation/compare","POST"]]){
      expect((await app.request(path,{method})).status).toBe(403);
    }
    const read=await app.request(prefs,{headers:{"Sec-Fetch-Site":"same-origin"}});
    expect(read.status).toBe(200);
    expect(await read.text()).not.toContain("test-only");
  });
  it("defaults off, persists privately and refuses stale cloud routing",async()=>{
    const {app,post,put,dir,local,openai}=await fixture();
    expect(await (await app.request(prefs)).json()).toMatchObject({data:{settings:defaults}});
    expect(local.issue).not.toHaveBeenCalled();
    expect((await post()).status).toBe(409);
    expect((await put(enabled)).status).toBe(200);
    expect(await (await post()).json()).toEqual({data:{text:"Größe"}});
    const cloud={...enabled,provider:"openai" as const,outputLanguage:"de-CH" as const};
    const saved=await put(cloud);
    expect(await saved.json()).toMatchObject({data:{ready:true,revision:revision(cloud)}});
    expect((await post()).status).toBe(409);
    expect(openai.transcribe).not.toHaveBeenCalled();
    expect(await (await post(revision(cloud),"audio/mp4")).json()).toEqual({data:{text:"Grösse"}});
    expect(local.transcribe).toHaveBeenCalledOnce();
    expect(JSON.parse(await readFile(join(dir,"dictation.json"),"utf8"))).toEqual(cloud);
  });
  it("refuses invalid preferences, large bodies, provider failures and empty results",async()=>{
    const {app,dir,post,put,local,openai}=await fixture();
    for(const bad of [{key:"x"},{url:"https://example.org"},{mode:"custom"},{model:"../x"},{terms:[""]},{corrections:[null]},{inputLanguage:"fr"}])
      expect((await put({...enabled,...bad})).status).toBe(400);
    expect(settingsOf(null)).toBeNull();
    await put(enabled);
    expect((await post(undefined,"application/json")).status).toBe(415);
    expect((await post(undefined,"audio/wav","99999999")).status).toBe(413);
    local.issue.mockResolvedValueOnce("No GPU");
    expect((await post()).status).toBe(503);
    local.transcribe.mockRejectedValueOnce(new Error("HIDDEN"));
    const failed=await post();
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("HIDDEN");
    local.transcribe.mockResolvedValueOnce("");
    expect((await post()).status).toBe(422);
    expect(openai.transcribe).not.toHaveBeenCalled();
    await writeFile(join(dir,"dictation.json"),"invalid");
    expect((await app.request(prefs)).status).toBe(503);
  });
  it("refuses linked preferences and oversized files before provider access", async () => {
    const {app,dir,local}=await fixture();
    const file=join(dir,"dictation.json");
    const original=join(dir,"original.json");
    await writeFile(original,JSON.stringify(enabled));
    await link(original,file);
    expect((await app.request(prefs)).status).toBe(503);
    await unlink(file);
    await writeFile(file,Buffer.alloc(256*1024+1));
    expect((await app.request(prefs)).status).toBe(503);
    await unlink(file);
    try { await symlink(original,file,"file"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error; return; }
    expect((await app.request(prefs)).status).toBe(503);
    expect(local.issue).not.toHaveBeenCalled();
    await unlink(original);
    expect((await app.request(prefs)).status).toBe(503);
  });
  it("applies literal dictionary entries once and preserves umlauts and words",()=>{
    expect(finishText({...enabled,mode:"clean",outputLanguage:"de-CH",terms:["Leadwright"],
      corrections:[{from:"x+",to:"$1"},{from:"foo",to:"bar"},{from:"bar",to:"baz"}]},
      "Ähm, leadwright x+ foo foobar bar, Straße ẞ ÄÖÜ")).toBe("Leadwright $1 bar foobar baz, Strasse SS ÄÖÜ");
  });
  it("checks configuration, forces inference and fails closed on CUDA failures",async()=>{
    const env={SHIPWRIGHT_DICTATION_PYTHON:resolve("python"),SHIPWRIGHT_DICTATION_MODELS:resolve("models"),SHIPWRIGHT_DICTATION_DEVICE:"cuda"};
    const run=vi.fn(async()=>"text");
    const provider=localProvider(env,run);
    expect(await localProvider({}).issue(enabled)).toContain("Python");
    expect(await localProvider({...env,SHIPWRIGHT_DICTATION_DEVICE:"other"}).issue(enabled)).toContain("cpu");
    expect(await provider.issue({...enabled,outputLanguage:"en"})).toContain("GGUF");
    run.mockRejectedValueOnce(Error("missing dll"));
    expect(await provider.issue(enabled)).toContain("cuda");
    expect(await provider.issue(enabled)).toContain("cuda");
    expect(run).toHaveBeenCalledOnce();
    expect(await provider.issue({...enabled,model:"small"})).toBeNull();
    expect(await provider.transcribe(enabled,Buffer.alloc(1),"wav",new AbortController().signal)).toBe("text");
    run.mockRejectedValueOnce(Error("GPU lost"));
    await expect(provider.transcribe(enabled,Buffer.alloc(1),"wav",new AbortController().signal)).rejects.toThrow();
    run.mockRejectedValueOnce(Error("still unavailable"));
    expect(await provider.issue({...enabled,model:"small"})).toContain("cuda");
  });
  it("compares the same recording locally with saved language and spelling but no editor or write",async()=>{
    const {app,dir,local,openai,put}=await fixture();
    const s={...enabled,mode:"professional" as const,outputLanguage:"de-CH" as const};
    const compare=(model:string,token=revision(s))=>app.request("/api/dictation/compare",{method:"POST",
      headers:{"content-type":"audio/wav","x-dictation-model":model,"x-dictation-revision":token},body:"fixture"});
    expect((await compare("turbo")).status).toBe(409);
    await put(s);
    expect((await compare("turbo","old")).status).toBe(409);
    expect((await compare("custom/path")).status).toBe(400);
    for(const model of ["turbo","parakeet-tdt-0.6b-v3","qwen3-asr-1.7b"]){
      expect(settingsOf({...s,model})).toBeTruthy();
      expect(await (await compare(model)).json()).toEqual({data:{text:"Grösse",warm:false,model,elapsedMs:expect.any(Number)}});
      expect(local.transcribe).toHaveBeenLastCalledWith({...s,model,mode:"verbatim"},Buffer.from("fixture"),"wav",expect.anything());
    }
    expect(JSON.parse(await readFile(join(dir,"dictation.json"),"utf8"))).toEqual(s);
    const cloud={...s,provider:"openai" as const};
    await put(cloud);
    expect((await compare("turbo",revision(cloud))).status).toBe(400);
    expect(openai.transcribe).not.toHaveBeenCalled();
    expect(local.transcribe).toHaveBeenCalledTimes(3);
  });

  it("uses a distinct ASR runtime, avoids repeated readiness inference and keeps editing separate",async()=>{
    const env={SHIPWRIGHT_DICTATION_PYTHON:resolve("python"),SHIPWRIGHT_DICTATION_DEVICE:"cuda",
      SHIPWRIGHT_DICTATION_ASR_ROOT:resolve("speech"),SHIPWRIGHT_DICTATION_EDITOR:resolve("editor.gguf")};
    const run=vi.fn(async()=>"test");
    const provider=localProvider(env,run);
    const s={...enabled,model:"qwen3-asr-1.7b" as const,outputLanguage:"en" as const};
    expect(provider.localModels?.().map(m=>m.installed)).toEqual([false,true,true]);
    expect(await provider.issue(s)).toBeNull();
    expect(await provider.issue(s)).toBeNull();
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenNthCalledWith(1,expect.stringContaining("venv"),expect.objectContaining({engine:"qwen",probe:true}),expect.anything(),expect.anything());
    await provider.transcribe(s,Buffer.from("clip"),"mp4",AbortSignal.timeout(500));
    expect(run).toHaveBeenLastCalledWith(env.SHIPWRIGHT_DICTATION_PYTHON,expect.objectContaining({engine:"editor",probe:false}),Buffer.from("test"),expect.anything());
    provider.release?.();
    expect(await provider.issue({...s,model:"parakeet-tdt-0.6b-v3",outputLanguage:"de"})).toBeNull();
    expect(run).toHaveBeenLastCalledWith(expect.stringContaining("venv"),expect.objectContaining({engine:"parakeet"}),expect.anything(),expect.anything());
  });

  it("uses the fixed OpenAI transcription route, separate editing and no retries",async()=>{
    const request=vi.fn<typeof fetch>();
    const signal=new AbortController().signal;
    const s={...enabled,provider:"openai" as const,terms:["Synthetic"]};
    const provider=cloudProvider("test-only",request);
    expect(await provider.issue(s)).toBeNull();
    expect(request).not.toHaveBeenCalled();
    const transcribe=(edit=false)=>provider.transcribe({...s,outputLanguage:edit?"en":"de",mode:edit?"custom":"verbatim",instructions:"Concise"},Buffer.from([0]),"mp4",signal);
    request.mockResolvedValueOnce(Response.json({text:"Hallo"}));
    expect(await transcribe()).toBe("Hallo");
    expect(request).toHaveBeenCalledOnce();
    const [url,options]=request.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    const body=options!.body as FormData;
    expect(body.get("languages[]")).toBe("de");
    expect(body.get("keywords[]")).toBe("Synthetic");
    expect(body.get("model")).toBe("gpt-transcribe");
    request.mockResolvedValueOnce(Response.json({text:"Hallo"})).mockResolvedValueOnce(Response.json({
      status:"completed",output:[{type:"message",content:[{type:"output_text",text:"Hello"}]}]}));
    expect(await transcribe(true)).toBe("Hello");
    expect(JSON.parse(String(request.mock.calls[2]![1]!.body))).toMatchObject({input:"Hallo",store:false,instructions:expect.stringContaining("Concise")});
    request.mockResolvedValueOnce(new Response("",{status:401}));
    await expect(transcribe()).rejects.toThrow("unavailable");
    expect(await provider.issue(s)).toContain("key");
    expect(await cloudProvider(undefined).issue(s)).toContain("key");
  });
});
