import { isChatMode, type AssistantOptions } from "../types/chatWire";

const draftKey = (id: string) => `assistant-chat-draft:${id}`;
export function readDraft(id: string): string {
  try { return sessionStorage.getItem(draftKey(id)) ?? ""; } catch { return ""; }
}
export function saveDraft(id: string, text: string) {
  try { if (text) sessionStorage.setItem(draftKey(id), text); else sessionStorage.removeItem(draftKey(id)); } catch { /* the current editor still retains text */ }
}
function submittedKey(id: string) { return `assistant-chat-submitted:${id}`; }
export function submitted(id: string): {text: string; clientId: string; assistantOptions?:AssistantOptions; images?:string[]} | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(submittedKey(id)) ?? "null");
    if (!value || typeof value.text!=="string" || typeof value.clientId!=="string") return;
    if (value.images!==undefined && (!Array.isArray(value.images) || !value.images.length || value.images.length>10 ||
      !value.images.every((name:unknown)=>typeof name==="string" && /^img-\d{13}-[0-9a-f]{8}\.(png|jpg|gif|webp)$/.test(name)))) {
      // Never submit an incomplete retry under the original id.
      return {...value,images:["Unavailable attachment"]};
    }
    return value;
  } catch { return undefined; }
}
export function rememberSubmitted(id: string, text: string, clientId: string, assistantOptions?:AssistantOptions,images?:string[]) {
  try {
    sessionStorage.setItem(submittedKey(id), JSON.stringify({text,clientId,assistantOptions,images}));
  } catch { /* keep the current input */ }
}
export function forgetSubmitted(id: string) {
  try { sessionStorage.removeItem(submittedKey(id)); } catch { /* current input is still available */ }
}
export function optionKey(id:string) { return "assistant-chat-options:" + id; }
export function savedOptions(id:string):Partial<AssistantOptions> | undefined {
  try {
    const value=JSON.parse(sessionStorage.getItem(optionKey(id)) ?? "null");
    if (value && typeof value === "object") {
      const model = typeof value.model === "string" ? value.model : undefined;
      const mode = value.mode === "dontAsk" || isChatMode(value.mode) ? value.mode : undefined;
      if (model || mode) return { ...(model ? { model } : {}), ...(mode ? { mode } : {}) };
    }
  } catch { /* defaults come from current assistant policy */ }
  return undefined;
}
