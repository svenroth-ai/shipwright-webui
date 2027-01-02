import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChatPane } from "../../chat/ChatPane";
import { assistantChatKey } from "../../../lib/assistantChatApi";
import { forgetSubmitted, readDraft, rememberSubmitted, saveDraft, submitted } from "../../../lib/assistantChatDraft";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { useAssistantChatChoices } from "../../../hooks/useAssistantChatChoices";

export function AssistantAdviceChat({view,conversationId,onUse,onGuided,help,emptyHint,suggestionLabel,primarySuggestion,canUseSuggestion,presentAssistantText,initialDraft}:{
  view:Pick<AssistantPageView,"id"|"name"|"status">;
  conversationId:string;
  onUse:(text:string)=>void;
  onGuided?:()=>void;
  help:string;
  emptyHint:string;
  suggestionLabel?:string;
  primarySuggestion?:boolean;
  canUseSuggestion?:(text:string)=>boolean;
  presentAssistantText?:(text:string,done:boolean)=>string;
  initialDraft?:string;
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
      {onGuided&&<button type="button" className="btn-outline" onClick={onGuided}>Use guided questions</button>}
    </div>;
  }
  return <>
    <p className="aw-muted focus-advice-help">{help}</p>
    {policy.adjusted && !remembered && <p role="status">Your chat defaults are unavailable here. Check the permitted choices before sending.</p>}
    {staleOptions && <div role="alert">The previous model or permission choice is no longer available.
      <button type="button" className="btn-outline" onClick={()=>{if(selection)choices?.onChange(selection);}}>Use current default</button>
    </div>}
    <div className="focus-advice-chat">
      <ChatPane taskId={conversationId} taskState="active" active
        conversation={{assistantId:view.id,assistantName:view.name,choices}}
        creatorInitialDraft={readDraft(conversationId)||initialDraft} creatorRecovery={submitted(conversationId)}
        creatorInputDisabled={settings.isError || staleOptions || unavailableOptions}
        onCreatorDraft={text=>saveDraft(conversationId,text)}
        onCreatorSubmitted={(text,id,options,images)=>rememberSubmitted(conversationId,text,id,options,images)}
        onCreatorSent={()=>forgetSubmitted(conversationId)}
        onCreatorActivity={onActivity}
        onUseSuggestion={onUse} suggestionLabel={suggestionLabel} primarySuggestion={primarySuggestion} canUseSuggestion={canUseSuggestion} presentAssistantText={presentAssistantText} onUnsupported={()=>undefined}
        emptyHint={emptyHint}/>
    </div>
  </>;
}
