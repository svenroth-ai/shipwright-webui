import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DictationSettingsCard } from "./DictationSettingsCard";

const form = {enabled:false,provider:"local",model:"turbo",inputLanguage:"de",outputLanguage:"de",mode:"verbatim",instructions:"",terms:[],corrections:[]};
afterEach(()=>{vi.unstubAllGlobals();Reflect.deleteProperty(navigator,"mediaDevices");});
// @covers FR-01.86
it("preserves unsaved settings on a readiness check and saves a correction explicitly",async()=>{
 const get=vi.fn(async (_url:string,init?:RequestInit)=>new Response(JSON.stringify({data:{settings:init?.method==="PUT"?JSON.parse(String(init.body)):form,ready:false,issue:"Local model unavailable",revision:"r1"}})));
 vi.stubGlobal("fetch",get);
 render(<DictationSettingsCard active/>);
 fireEvent.click(await screen.findByRole("checkbox",{name:"Enable dictation"}));
 fireEvent.click(screen.getByRole("button",{name:"+ Add correction"}));
 fireEvent.change(screen.getByLabelText("Spoken"),{target:{value:"ship right"}});
 fireEvent.change(screen.getByLabelText("Write instead"),{target:{value:"Shipwright"}});
 fireEvent.click(screen.getByRole("button",{name:"Check again"}));
 await waitFor(()=>expect(screen.getByRole("button",{name:"Check again"})).toBeEnabled());
 expect(screen.getByRole("checkbox",{name:"Enable dictation"})).toBeChecked();
 expect(screen.getByLabelText("Spoken")).toHaveValue("ship right");
 fireEvent.click(screen.getByRole("button",{name:"Save settings"}));
 await screen.findByText("Saved.");
 expect(get.mock.calls.find(([,opts])=>opts?.method==="PUT")?.[1]?.body).toContain('"from":"ship right","to":"Shipwright"');
});

// @covers FR-01.86
it("distinguishes a ready provider from unavailable browser microphone capture",async()=>{
  vi.stubGlobal("isSecureContext",false);
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({data:{settings:{...form,enabled:true},ready:true,issue:null,revision:"r2"}}))));
  render(<DictationSettingsCard active/>);
  await screen.findByText("Saved settings: provider ready, microphone unavailable in this browser.");
  expect(screen.getByText("Microphone recording requires HTTPS or a localhost connection.")).toBeVisible();
  expect(screen.queryByText("Saved settings: ready to dictate.")).toBeNull();
});

const installed = [
  {model:"turbo",installed:true,issue:null},
  {model:"parakeet-tdt-0.6b-v3",installed:true,issue:null},
  {model:"qwen3-asr-1.7b",installed:true,issue:null},
];
const localView={settings:{...form,enabled:true},ready:true,issue:null,revision:"local-revision",localModels:installed};
const trackStop=vi.fn();
function recordingFixture(){
  class Recorder {
    state="inactive";
    mimeType="audio/webm";
    stream={getTracks:()=>[{stop:trackStop}]};
    ondataavailable?: (event:{data:Blob})=>void;
    onstop?:()=>void;
    static isTypeSupported(){return true;}
    start(){this.state="recording";}
    stop(){this.state="inactive";this.ondataavailable?.({data:new Blob(["synthetic speech"],{type:"audio/webm"})});this.onstop?.();}
  }
  vi.stubGlobal("isSecureContext",true);
  vi.stubGlobal("MediaRecorder",Recorder);
  Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{getUserMedia:vi.fn(async()=>({getTracks:()=>[{stop:trackStop}]}))}});
}
const response=(data:unknown)=>new Response(JSON.stringify({data}));

// @covers FR-01.86
it("compares one recording sequentially using saved local settings and shows independent model errors without saving",async()=>{
  recordingFixture();
  let resolveFirst!:(r:Response)=>void;
  const first=new Promise<Response>(resolve=>{resolveFirst=resolve;});
  const fetcher=vi.fn(async (url:string,init?:RequestInit)=>{
    if(url.includes("/settings/"))return response(localView);
    const model=new Headers(init?.headers).get("X-Dictation-Model");
    if(model==="turbo")return first;
    if(model==="parakeet-tdt-0.6b-v3")return new Response(JSON.stringify({error:"Local inference failed."}),{status:503});
    return response({model,text:"Ein synthetischer Test.",elapsedMs:540,warm:true});
  });
  vi.stubGlobal("fetch",fetcher);
  render(<DictationSettingsCard active/>);
  const model=await screen.findByLabelText("Local model");
  fireEvent.change(model,{target:{value:"qwen3-asr-1.7b"}});
  expect(model).toHaveValue("qwen3-asr-1.7b");
  fireEvent.click(screen.getByRole("button",{name:"Record sample"}));
  fireEvent.click(await screen.findByRole("button",{name:"Stop recording"}));
  const comparison=screen.getByRole("region",{name:"Compare local models"});
  expect(screen.getByRole("button",{name:"Save settings"})).toBeDisabled();
  await waitFor(()=>expect(fetcher.mock.calls.filter(([url])=>url==="/api/dictation/compare")).toHaveLength(1));
  await act(async()=>resolveFirst(response({model:"turbo",text:"Ein Test.",elapsedMs:1500,warm:false})));
  expect(await within(comparison).findByText("Ein synthetischer Test.")).toBeVisible();
  expect(within(comparison).getByText("Ein Test.")).toBeVisible();
  expect(within(comparison).getByText("1.5 s")).toBeVisible();
  expect(within(comparison).getByText("Already loaded")).toBeVisible();
  expect(within(comparison).getByText("Local inference failed.")).toBeVisible();
  const requests=fetcher.mock.calls.filter(([url])=>url==="/api/dictation/compare");
  expect(requests).toHaveLength(3);
  expect(requests.map(([,init])=>new Headers(init?.headers).get("X-Dictation-Model"))).toEqual(installed.map(item=>item.model));
  expect(requests.every(([,init])=>init?.body===requests[0][1]?.body && new Headers(init?.headers).get("X-Dictation-Revision")==="local-revision")).toBe(true);
  expect(fetcher.mock.calls.every(([url,init])=>url!=="/api/dictation" && init?.method!=="PUT")).toBe(true);
  expect(screen.getByRole("button",{name:"Save settings"})).toBeEnabled();
  expect(model).toHaveValue("qwen3-asr-1.7b");
});

// @covers FR-01.86
it("does not compare while saved cloud settings are active, even with an unsaved local selection",async()=>{
  recordingFixture();
  vi.stubGlobal("fetch",vi.fn(async()=>response({...localView,settings:{...localView.settings,provider:"openai"}})));
  render(<DictationSettingsCard active/>);
  await screen.findByText("Enable and save local dictation to compare models.");
  fireEvent.change(screen.getByLabelText("Transcription provider"),{target:{value:"local"}});
  expect(screen.getByRole("option",{name:"Qwen3-ASR 1.7B"})).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Record sample"})).toBeNull();
});

// @covers FR-01.86
it("shows unavailable local installations and stops comparison when the saved revision changed",async()=>{
  recordingFixture();
  const fetcher=vi.fn(async(url:string)=>{
    if(url.includes("/settings/"))return response({...localView,localModels:installed.map(item=>item.model==="qwen3-asr-1.7b"?{...item,installed:false,issue:"Model not installed."}:item)});
    return new Response(JSON.stringify({error:"Refresh dictation settings."}),{status:409});
  });
  vi.stubGlobal("fetch",fetcher);
  render(<DictationSettingsCard active/>);
  expect(await screen.findByRole("option",{name:"Qwen3-ASR 1.7B (unavailable)"})).toBeDisabled();
  expect(screen.getByText("Model not installed.")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Record sample"}));
  fireEvent.click(await screen.findByRole("button",{name:"Stop recording"}));
  expect(await screen.findByText(/Comparison paused/)).toBeVisible();
  expect(screen.getByText("Not compared")).toBeVisible();
  expect(fetcher.mock.calls.filter(([url])=>url==="/api/dictation/compare")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button",{name:"Discard recording"}));
  expect(screen.getByRole("button",{name:"Save settings"})).toBeEnabled();
});

// @covers FR-01.86
it("keeps the same sample for retry when the host is busy",async()=>{
  recordingFixture();
  const clips: unknown[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init?:RequestInit)=>{
    if(url.includes("/settings/"))return response(localView);
    clips.push(init?.body);
    if(clips.length===1)return new Response(JSON.stringify({error:"Busy"}),{status:429});
    const model=new Headers(init?.headers).get("X-Dictation-Model");
    return response({model,text:"Done",elapsedMs:230,warm:true});
  }));
  render(<DictationSettingsCard active/>);
  fireEvent.click(await screen.findByRole("button",{name:"Record sample"}));
  fireEvent.click(await screen.findByRole("button",{name:"Stop recording"}));
  expect(await screen.findByText(/Retry this recording/)).toBeVisible();
  expect(clips).toHaveLength(1);
  fireEvent.click(screen.getByRole("button",{name:"Retry"}));
  await waitFor(()=>expect(clips).toHaveLength(4));
  expect(clips[0]).toBeInstanceOf(Blob);
  expect(new Set(clips).size).toBe(1);
});

// @covers FR-01.86
it("aborts on leaving Settings and never requests the next engine",async()=>{
  recordingFixture();
  let resolve!:(value:Response)=>void;
  const delayed=new Promise<Response>(done=>{resolve=done;});
  const fetcher=vi.fn(async(url:string)=>url.includes("/settings/")?response(localView):delayed);
  vi.stubGlobal("fetch",fetcher);
  const {rerender}=render(<DictationSettingsCard active/>);
  fireEvent.click(await screen.findByRole("button",{name:"Record sample"}));
  fireEvent.click(await screen.findByRole("button",{name:"Stop recording"}));
  await waitFor(()=>expect(fetcher.mock.calls.filter(([url])=>url==="/api/dictation/compare")).toHaveLength(1));
  rerender(<DictationSettingsCard active={false}/>);
  await act(async()=>resolve(response({model:"turbo",text:"Late transcript",elapsedMs:100,warm:true})));
  expect(screen.queryByText("Late transcript")).toBeNull();
  expect(fetcher.mock.calls.filter(([url])=>url==="/api/dictation/compare")).toHaveLength(1);
});
