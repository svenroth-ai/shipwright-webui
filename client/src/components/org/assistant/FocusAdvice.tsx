import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChatPane } from "../../chat/ChatPane";
import { assistantChatId, assistantChatKey } from "../../../lib/assistantChatApi";
import { forgetSubmitted, readDraft, rememberSubmitted, saveDraft, submitted } from "../../../lib/assistantChatDraft";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { useAssistantChatChoices } from "../../../hooks/useAssistantChatChoices";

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

export function FocusAdvice({ view, conversationId, onUse, onGuided }: {
  view: AssistantPageView;
  conversationId: string;
  onUse: (text: string) => void;
  onGuided: () => void;
}) {
  const {settings,policy,remembered,selection,staleOptions,unavailableOptions,choices} = useAssistantChatChoices(view.id,conversationId);
  const qc = useQueryClient();
  const onActivity = useCallback((running: boolean) => {
    if (!running) void qc.invalidateQueries({ queryKey: assistantChatKey });
  }, [qc]);
  if (settings.isPending) return <p role="status">Checking the available chat options…</p>;
  if (!policy || view.status !== "active") {
    return <div role="status">
      <p>{settings.isError ? "Chat options could not be loaded." : "Interactive chat is unavailable for this assistant."}</p>
      {settings.isError && <button type="button" className="btn-outline" onClick={() => void settings.refetch()}>Try again</button>}
      <button type="button" className="btn-outline" onClick={onGuided}>Use guided questions</button>
    </div>;
  }
  return <>
    <p className="aw-muted focus-advice-help">Use your assistant’s normal budget and permissions. Resume in Chat any time. The focus changes only when you save it.</p>
    {policy.adjusted && !remembered && <p role="status">Your chat defaults are unavailable here. Check the permitted choices before sending.</p>}
    {staleOptions && <div role="alert">The previous model or permission choice is no longer available.
      <button type="button" className="btn-outline" onClick={()=>{if(selection)choices?.onChange(selection);}}>Use current default</button>
    </div>}
    <div className="focus-advice-chat">
      <ChatPane taskId={conversationId} taskState="active" active
        conversation={{assistantId:view.id,assistantName:view.name,choices}}
        creatorInitialDraft={readDraft(conversationId)} creatorRecovery={submitted(conversationId)}
        creatorInputDisabled={settings.isError || staleOptions || unavailableOptions}
        onCreatorDraft={text=>saveDraft(conversationId,text)}
        onCreatorSubmitted={(text,id,options,images)=>rememberSubmitted(conversationId,text,id,options,images)}
        onCreatorSent={()=>forgetSubmitted(conversationId)}
        onCreatorActivity={onActivity}
        onUseSuggestion={onUse} onUnsupported={()=>undefined}
        emptyHint="Discuss your learning focus."/>
    </div>
  </>;
}
