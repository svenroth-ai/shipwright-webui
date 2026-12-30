import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { Socket } from "node:net";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./dictation-worker.py",import.meta.url));
const failed = () => new Error("Local inference failed");
export type LocalRun = (python:string, config:object, bytes:Buffer, signal:AbortSignal)=>Promise<string>;

function start(python:string) {
  const env:NodeJS.ProcessEnv = {
    HF_HUB_OFFLINE:"1", TRANSFORMERS_OFFLINE:"1", HF_HUB_DISABLE_TELEMETRY:"1", TOKENIZERS_PARALLELISM:"false",
  };
  for (const key of ["PATH","SystemRoot","TEMP","TMP","LD_LIBRARY_PATH","CUDA_PATH"]) {
    if (process.env[key]) env[key]=process.env[key];
  }
  return spawn(python,["-I","-B",script],{env,windowsHide:true});
}

type Child = ChildProcessWithoutNullStreams;
interface Worker {
  key:string;
  child:Child;
  timer?:NodeJS.Timeout;
  reject?:()=>void;
  closed:Promise<void>;
}

// A single warm recognizer bounds GPU use. Changing model waits for the old
// process to exit. The optional CPU editor lives only for its own request.
export class DictationWorker {
  private current?: Worker;
  private stopping?: Promise<void>;
  private busy=false;
  constructor(private readonly idleMs=300_000, private readonly spawnWorker=start) {}

  warm(key:string) { return this.current?.key===key && !this.busy; }

  stop() {
    const w=this.current;
    if (!w) return;
    this.current=undefined;
    clearTimeout(w.timer);
    w.reject?.();
    w.child.ref();
    for(const pipe of w.child.stdio) if(pipe instanceof Socket) pipe.ref();
    this.stopping=w.closed;
    w.child.kill("SIGKILL");
  }

  private open(key:string,python:string) {
    const child=this.spawnWorker(python);
    const w:Worker={key,child,closed:new Promise(resolve=>child.once("close",()=>resolve()))};
    this.current=w;
    const fail=()=>{if(this.current===w) this.stop();};
    child.once("error",fail);
    child.stdin.on("error",fail);
    child.stdout.on("error",fail);
    child.stderr.on("error",fail);
    child.stderr.resume();
    child.once("close",fail);
    return w;
  }

  async run(key:string,python:string,config:object,bytes:Buffer,signal:AbortSignal):Promise<string> {
    if (this.busy) throw failed();
    this.busy=true;
    try {
      signal.throwIfAborted();
      if (this.current?.key!==key) this.stop();
      if (this.stopping) {
        const deadline=AbortSignal.any([signal,AbortSignal.timeout(5000)]);
        await new Promise<void>((resolve,reject)=>{
          const abort=()=>reject(failed());
          deadline.addEventListener("abort",abort,{once:true});
          void this.stopping!.then(()=>{deadline.removeEventListener("abort",abort);resolve();});
        });
        this.stopping=undefined;
      }
      signal.throwIfAborted();
      const w=this.current ?? this.open(key,python);
      clearTimeout(w.timer);
      const child=w.child;
      child.ref();
      for(const pipe of child.stdio) if(pipe instanceof Socket) pipe.ref();
      const text=await new Promise<string>((resolve,reject)=>{
        let buffer=Buffer.alloc(0);
        const abort=()=>this.stop();
        const clean=()=>{
          child.stdout.off("data",read);
          signal.removeEventListener("abort",abort);
          w.reject=undefined;
        };
        const read=(data:Buffer)=>{
          if (buffer.length+data.length>256*1024) return abort();
          buffer=Buffer.concat([buffer,data]);
          if (!buffer.includes(10)) return;
          try {
            const response=JSON.parse(buffer.toString("utf8"));
            if(typeof response.text!=="string") return abort();
            clean();
            resolve(response.text);
          } catch { abort(); }
        };
        w.reject=()=>{ clean();reject(failed()); };
        signal.addEventListener("abort",abort,{once:true});
        child.stdout.on("data",read);
        child.stdin.write(JSON.stringify({...config,size:bytes.length})+"\n");
        if(bytes.length) child.stdin.write(bytes);
      });
      if(this.current===w) {
        w.timer=setTimeout(()=>this.stop(),this.idleMs);
        w.timer.unref();
        child.unref();
        for(const pipe of child.stdio) if(pipe instanceof Socket) pipe.unref();
      }
      return text;
    } catch(error) {
      this.stop();
      throw error;
    } finally { this.busy=false; }
  }
}
