import { useEffect, useRef } from "react";
import { isChatMode, type ChatClientFrame, type ChatMeta, type ChatMode } from "../../types/chatWire";
import { hasLiveProcess } from "./chatModelMode";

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

// A phone may suspend the tab before a chip change reaches the socket.
// Store only unacknowledged settings. Never replay a message or change a live process.
export function usePrelaunchChoice(id:string, ready:boolean, meta:ChatMeta|null, act:(frame:ChatClientFrame)=>void) {
  const key = "chat:prelaunch:" + id;
  const restored = useRef<string|null>(null);
  useEffect(() => {
    if (!ready || !meta) { restored.current=null; return; }
    if (hasLiveProcess(meta)) { store(key,{}); return; }
    const choice=pending(key);
    if (choice.mode===meta.mode) delete choice.mode;
    if (choice.model===meta.model) delete choice.model;
    store(key,choice);
    if (restored.current===key) return;
    restored.current=key;
    if (choice.model!==undefined) act({type:"set_model",model:choice.model});
    if (choice.mode) act({type:"set_mode",mode:choice.mode});
  }, [act,key,ready,meta]);
  return (frame:Setting) => {
    if (ready && !hasLiveProcess(meta)) {
      const choice=pending(key);
      if (frame.type==="set_model") choice.model=frame.model;
      else if (isChatMode(frame.mode)) choice.mode=frame.mode;
      store(key,choice);
    }
    act(frame);
  };
}
