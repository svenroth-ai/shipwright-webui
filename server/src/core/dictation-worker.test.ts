import { spawn } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { DictationWorker } from "./dictation-worker.js";

// Fixed stand-in for the isolated Python process. It never sees host audio.
const stub = String.raw`
let buf=Buffer.alloc(0);
process.stdin.on("data",data=>{
  buf=Buffer.concat([buf,data]);
  const n=buf.indexOf(10);
  if(n<0) return;
  const config=JSON.parse(buf.subarray(0,n));
  if(buf.length<n+1+config.size) return;
  const raw=buf.subarray(n+1);
  buf=Buffer.alloc(0);
  if(config.type==="hang") return;
  if(config.type==="exit") process.exit(1);
  if(config.type==="oversize") return process.stdout.write("X".repeat(300000));
  if(config.type==="bad") return process.stdout.write("broken\n");
  const response=JSON.stringify({text:raw.toString("utf8")})+"\n";
  process.stdout.write(response.slice(0,4));
  setImmediate(()=>process.stdout.write(response.slice(4)));
});
`;
function fixture(idle=5000) {
  const start=vi.fn(()=>spawn(process.execPath,["-e",stub],{windowsHide:true}));
  const worker=new DictationWorker(idle,start);
  const run=(key:string,type="ok",signal=AbortSignal.timeout(8000))=>
    worker.run(key,"python",{type},Buffer.from("Über\nvier"),signal);
  return {worker,start,run};
}

describe("bounded local ASR worker",()=>{
  it("reuses one process, drains split replies and evicts after inactivity",async()=>{
    const {worker,start,run}=fixture(250);
    try {
      expect(await run("one")).toBe("Über\nvier");
      expect(worker.warm("one")).toBe(true);
      expect(await run("one")).toBe("Über\nvier");
      expect(start).toHaveBeenCalledTimes(1);
      await run("two");
      expect(start).toHaveBeenCalledTimes(2);
      expect(start.mock.results[0].value.killed).toBe(true);
      await vi.waitFor(()=>expect(worker.warm("two")).toBe(false),{timeout:3000});
      expect(start.mock.results[1].value.killed).toBe(true);
    } finally { worker.stop(); }
  },15000);

  it("does not queue another recording or reuse a cancelled inference",async()=>{
    const {worker,start,run}=fixture();
    try {
      const stop=new AbortController();
      const pending=run("one","hang",stop.signal);
      await expect(run("two")).rejects.toThrow();
      stop.abort();
      await expect(pending).rejects.toThrow();
      await expect(run("one","ok",stop.signal)).rejects.toThrow();
      expect(await run("one")).toBe("Über\nvier");
      expect(start).toHaveBeenCalledTimes(2);
    } finally { worker.stop(); }
  },15000);

  it.each(["oversize","bad","exit"])("discards a failed process (%s)",async type=>{
    const {worker,run}=fixture();
    try {
      await expect(run("one",type)).rejects.toThrow("Local inference failed");
      expect(worker.warm("one")).toBe(false);
      expect(await run("one")).toBe("Über\nvier");
    } finally { worker.stop(); }
  },15000);
});
