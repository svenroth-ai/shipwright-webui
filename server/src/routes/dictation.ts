import { Hono, type Context } from "hono";
import { open, writeFile, lstat, mkdir, rename, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { comparisonModels, defaults, finishText, revision, settingsOf, type DictationSettings, type SpeechProvider } from "../core/dictation.js";
import { localProvider } from "../core/dictation-local.js";
import { cloudProvider } from "../core/dictation-cloud.js";
import { writeTextAtomic } from "../core/atomic-text-write.js";

import { createOperatorRouteGuard, sharedOperatorRouteAudit, type OperatorRouteGuardDeps } from "../lib/operator-route-guard.js";

// Take the server-only key out of the inherited environment before spawning tasks.
export function prepareDictation(env: NodeJS.ProcessEnv) {
  const openai = cloudProvider(env.SHIPWRIGHT_DICTATION_OPENAI_KEY);
  delete env.SHIPWRIGHT_DICTATION_OPENAI_KEY;
  return (app: Hono, directory:string, policy:OperatorRouteGuardDeps["policy"]) => {
    const guard = createOperatorRouteGuard({policy,audit:sharedOperatorRouteAudit(directory)});
    app.use(settingsPath,guard);
    app.use("/api/dictation",guard);
    app.use("/api/dictation/compare",guard);
    app.route("/",createDictationRoutes(directory,{local:localProvider(env),openai}));
  };
}

const settingsPath = "/api/settings/dictation";
const audioLimit = 20*1024*1024;
const settingsLimit = 256*1024;

async function body(c: Context, limit: number) {
  const stream=c.req.raw.body;
  if(!stream || Number(c.req.header("content-length"))>limit) return null;
  const reader=stream.getReader();
  let expired=false;
  const timer=setTimeout(()=>{expired=true;void reader.cancel().catch(()=>{});},15000);
  let ended=false;
  const chunks:Buffer[]=[];
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) {ended=true;break;}
      if((size+=value.length)>limit) return null;
      chunks.push(Buffer.from(value));
    }
    return expired ? null : Buffer.concat(chunks);
  } finally {
    clearTimeout(timer);
    if(!ended) void reader.cancel().catch(()=>{});
  }
}

export function createDictationRoutes(directory:string, providers:Record<"local"|"openai",SpeechProvider>={
  local:localProvider(),openai:cloudProvider(undefined),
}) {
  const app=new Hono();
  const path=join(directory,"dictation.json");
  // Share reads and serialize probes with writes. Never queue microphone data.
  let writing: Promise<void> | undefined;
  let reading: Promise<Awaited<ReturnType<typeof view>>> | undefined;
  function beginWrite() {
    let release!: () => void;
    writing = new Promise<void>(resolve => { release = resolve; });
    return () => { writing = undefined; release(); };
  }
  async function load() {
    // Open first, validate the descriptor and its current name, then read only the bounded snapshot.
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(async (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      const named = await lstat(path).catch((missing: NodeJS.ErrnoException) => {
        if (missing.code !== "ENOENT") throw missing;
        return null;
      });
      if (named) throw new Error("Invalid preferences");
      return null;
    });
    if (!handle) return defaults;
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.nlink !== 1 || opened.size > settingsLimit) throw new Error("Invalid preferences");
      const named = await lstat(path);
      if (!named.isFile() || named.isSymbolicLink() || named.nlink !== 1 ||
          named.dev !== opened.dev || named.ino !== opened.ino || named.size !== opened.size) throw new Error("Invalid preferences");
      const bytes = Buffer.alloc(opened.size);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (!bytesRead) throw new Error("Invalid preferences");
        offset += bytesRead;
      }
      const after = await handle.stat();
      if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.nlink !== 1) throw new Error("Invalid preferences");
      const settings = settingsOf(JSON.parse(bytes.toString("utf8")));
      if (!settings) throw new Error("Invalid preferences");
      return settings;
    } finally {
      await handle.close();
    }
  }
  async function view(settings:DictationSettings) {
    const localModels=providers.local.localModels?.();
    const issue=settings.enabled ? await providers[settings.provider].issue(settings) : null;
    return {data:{settings,ready:settings.enabled && !issue,issue,revision:revision(settings),localModels}};
  }
  app.get(settingsPath,async c=>{
    c.header("Cache-Control","no-store");
    try {
      while (writing) await writing;
      reading ??= load().then(view).finally(() => { reading = undefined; });
      return c.json(await reading);
    }
    catch {return c.json({error:"Cannot read dictation settings."},503);}
  });
  app.put(settingsPath,async c=>{
    c.header("Cache-Control","no-store");
    if(writing || reading) return c.json({error:"Wait for dictation to finish and retry."},429);
    const release = beginWrite();
    try {
      const bytes=await body(c,settingsLimit);
      if(!bytes) return c.json({error:"Settings are too large."},413);
      const settings=settingsOf(JSON.parse(bytes.toString()));
      if(!settings) return c.json({error:"Check the dictation settings and dictionary entries."},400);
      await mkdir(directory,{recursive:true,mode:0o700});
      await writeTextAtomic(path,JSON.stringify(settings),{
        writeFile:(p,data)=>writeFile(p,data,{mode:0o600,flag:"wx"}),rename,unlink,
      });
      if(!settings.enabled || settings.provider!=="local") providers.local.release?.();
      return c.json(await view(settings));
    } catch {return c.json({error:"Cannot save dictation settings."},400);}
    finally {release();}
  });
  async function transcribe(c:Context,compare:boolean) {
    c.header("Cache-Control","no-store");
    if(writing || reading) return c.json({error:"Wait for dictation to finish and retry."},429);
    const release = beginWrite();
    try {
      const settings=await load();
      const token=c.req.header("x-dictation-revision");
      if(!settings.enabled || token!==revision(settings)) return c.json({error:"Refresh dictation settings before recording."},409);
      const model=comparisonModels.find(id=>id===c.req.header("x-dictation-model"));
      if(compare && (settings.provider!=="local" || !model))
        return c.json({error:"Choose an available local comparison model."},400);
      const format=/^audio\/(webm|ogg|mp4|wav)(?:;|$)/i.exec(c.req.header("content-type")??"")?.[1]?.toLowerCase();
      if(!format) return c.json({error:"Unsupported recording format."},415);
      const audio=await body(c,audioLimit);
      if(!audio?.length) return c.json({error:"Record up to 20 MiB of audio."},413);
      const provider=providers[settings.provider];
      // Compare raw recognition, without rewriting or translating any candidate.
      const selected:DictationSettings=compare && model ? {
        ...settings,model,mode:"verbatim",instructions:"",
        outputLanguage:settings.inputLanguage==="de" && settings.outputLanguage==="de-CH" ? "de-CH" : settings.inputLanguage,
      } : settings;
      const issue=compare ? provider.localModels?.().find(m=>m.model===model)?.issue : await provider.issue(settings);
      if(issue) return c.json({error:issue},503);
      if(token!==revision(await load())) return c.json({error:"Refresh dictation settings."},409);
      const signal=AbortSignal.any([c.req.raw.signal,AbortSignal.timeout(compare ? 180000 : 120000)]);
      const warm=provider.warm?.(selected.model) ?? false;
      const start=performance.now();
      const text=finishText(selected,await provider.transcribe(selected,audio,format,signal));
      if(!text) return c.json({error:"No speech detected."},422);
      if(compare) return c.json({data:{text,model,warm,elapsedMs:Math.round(performance.now()-start)}});
      return c.json({data:{text}});
    } catch {return c.json({error:"Dictation failed. Check the recording and provider settings."},502);}
    finally {release();}
  }
  app.post("/api/dictation",c=>transcribe(c,false));
  app.post("/api/dictation/compare",c=>transcribe(c,true));
  return app;
}
