import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { assistantChatKey, readAssistantChatOptions } from "../lib/assistantChatApi";
import { optionKey, savedOptions, submitted } from "../lib/assistantChatDraft";
import type { AssistantOptions } from "../types/chatWire";

/** The current server policy controls sends, even when this tab has a saved preference. */
export function useAssistantChatChoices(assistantId:string | null | undefined, conversationId:string | undefined) {
  const settings = useQuery({queryKey:[...assistantChatKey,"options",assistantId],queryFn:()=>readAssistantChatOptions(assistantId!),enabled:!!assistantId && !!conversationId,retry:false});
  const [chosen,setChosen]=useState<{conversationId:string; value:AssistantOptions}>();
  const remembered=conversationId ? (chosen?.conversationId===conversationId ? chosen.value : savedOptions(conversationId)) ?? submitted(conversationId)?.assistantOptions : undefined;
  const policy=settings.data;
  const rememberedAllowed=!!remembered && !!policy && policy.models.includes(remembered.model) && policy.modes.includes(remembered.mode);
  const selection=policy ? (rememberedAllowed ? remembered! : {model:policy.defaultModel,mode:policy.defaultMode}) : undefined;
  const staleOptions=!!remembered && !!policy && !rememberedAllowed;
  const unavailableOptions=!!remembered && policy===null;
  const choices=policy && selection && conversationId ? {models:policy.models,modes:policy.modes,selection,onChange:(value:AssistantOptions)=>{
    if (!policy.models.includes(value.model) || !policy.modes.includes(value.mode)) return;
    setChosen({conversationId,value});
    try {sessionStorage.setItem(optionKey(conversationId),JSON.stringify(value));}catch { /* selected for this view */ }
  }} : undefined;
  return {settings,policy,remembered,selection,staleOptions,unavailableOptions,choices};
}
