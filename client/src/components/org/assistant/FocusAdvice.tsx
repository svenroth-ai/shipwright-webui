import { assistantChatId } from "../../../lib/assistantChatApi";
import { saveDraft } from "../../../lib/assistantChatDraft";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { AssistantAdviceChat } from "./AssistantAdviceChat";

export function beginFocusAdvice(view: AssistantPageView, text: string, structured=false): string {
  const key = `assistant-focus-conversation:${view.id}`;
  try {
    const previous = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (previous?.rev === view.rev && previous.text === text && Boolean(previous.structured)===structured &&
        typeof previous.id === "string" && /^[a-f0-9-]{36}$/.test(previous.id)) return previous.id;
  } catch { /* The new conversation still works in this editor. */ }
  const id = assistantChatId();
  saveDraft(id, "Help me refine my learning focus." + (text ? "\nCurrent idea: " + text : "") +
    (structured?"\nConsider your current role and active skill. Discuss relevance, generalizable patterns and exceptions. When we agree, propose the four fields Objective, Include, Exclude and Generalization, each under its own heading, with no changes applied.":"\nAsk me any useful questions. When we agree, suggest a concise, single-line focus of at most 500 characters."));
  try { sessionStorage.setItem(key, JSON.stringify({rev:view.rev,text,id,...(structured?{structured:true}:{})})); } catch { /* Keep the conversation within this editor. */ }
  return id;
}

export function FocusAdvice({view,conversationId,onUse,onGuided}:{view:AssistantPageView;conversationId:string;onUse:(text:string)=>void;onGuided:()=>void}) {
  return <AssistantAdviceChat view={view} conversationId={conversationId} onUse={onUse} onGuided={onGuided}
    help="Use your assistant’s normal budget and permissions. Resume in Chat any time. The focus changes only when you save it."
    emptyHint="Discuss your learning focus."/>;
}
