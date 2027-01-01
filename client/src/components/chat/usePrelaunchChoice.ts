import { useEffect, useState } from "react";
import { isChatMode, type ChatClientFrame, type ChatMeta, type ChatMode } from "../../types/chatWire";
import { hasLiveProcess, pillModel } from "./chatModelMode";

type Choice = { model?: string | null; mode?: ChatMode };
type Setting = Extract<ChatClientFrame, {type:"set_model"|"set_mode"}>;

function pending(key:string): Choice {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    return {
      ...(isChatMode(value.mode) ? {mode:value.mode} : {}),
      ...(value.model === null || typeof value.model === "string" ? {model:value.model} : {}),
    };
  } catch { return {}; }
}

function store(key:string, value:Choice) {
  try {
    if (Object.keys(value).length) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch { /* A connected session still remembers its selection. */ }
}

function differences(choice:Choice, meta:ChatMeta):Choice {
  return {
    ...(choice.model!==undefined && (choice.model===null ? meta.model!==null && !(hasLiveProcess(meta) && meta.startedOnDefault) /* a process started on the default names its id */ : pillModel(choice.model,meta.models)!==pillModel(meta.model,meta.models)) ? {model:choice.model} : {}),
    ...(choice.mode && choice.mode!==meta.mode ? {mode:choice.mode} : {}),
  };
}

// The server confirms a prelaunch selection. Keep an unacknowledged choice
// in the originating tab, but never silently replay it into a new socket:
// another tab may have changed the same conversation in the meantime.
export function usePrelaunchChoice(id:string, ready:boolean, meta:ChatMeta|null, act:(frame:ChatClientFrame)=>void) {
  const key = "chat:prelaunch:" + id;
  const [, update] = useState(0);
  const choice = pending(key);
  const outstanding = ready && meta ? differences(choice,meta) : choice;
  const notConfirmed = Object.keys(outstanding).length>0;
  const canApply = ready && !!meta && !hasLiveProcess(meta) && meta.status!=="starting" && meta.status!=="running";
  function keep(value:Choice) {
    store(key,value);
    update(current=>current+1);
  }
  useEffect(()=>{
    // A cold acknowledgement only confirms the current server's memory.
    // Keep the explicit choice through reload or a server restart until the
    // process confirms it. Another tab's different choice requires consent.
    if (!ready || !meta || !hasLiveProcess(meta) || !Object.keys(choice).length) return;
    const remaining=differences(choice,meta);
    if(Object.keys(remaining).length===Object.keys(choice).length) return;
    store(key,remaining);
    update(current=>current+1);
  },[key,ready,meta]);

  function choose(frame:Setting) {
    if (canApply) {
      const value=pending(key);
      if(frame.type==="set_model")value.model=frame.model;
      else if(isChatMode(frame.mode))value.mode=frame.mode;
      keep(value);
    }
    act(frame);
  }
  function apply() {
    if(!canApply)return;
    if(outstanding.model!==undefined)act({type:"set_model", model:outstanding.model});
    if(outstanding.mode)act({type:"set_mode", mode:outstanding.mode});
  }
  return {choose,apply,discard:()=>keep({}),notConfirmed,canApply};
}
