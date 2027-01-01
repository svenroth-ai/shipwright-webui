import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { assistantChatKey, readAssistantChatOptions } from "../lib/assistantChatApi";
import { optionKey, savedOptions, submitted } from "../lib/assistantChatDraft";
import type { AssistantOptions } from "../types/chatWire";

/** A pending submission retains its exact options; only an explicit menu choice
 * persists as a conversation preference. An ordinary send keeps inheriting. */
export function useAssistantChatChoices(assistantId:string | null | undefined, conversationId:string | undefined) {
  const settings = useQuery({queryKey:[...assistantChatKey,"options",assistantId],queryFn:()=>readAssistantChatOptions(assistantId!),enabled:!!assistantId && !!conversationId,retry:false});
  const [chosen,setChosen] = useState<{conversationId:string; value:Partial<AssistantOptions>}>();
  const preference = conversationId ? (chosen?.conversationId === conversationId ? chosen.value : savedOptions(conversationId)) : undefined;
  const pending = conversationId ? submitted(conversationId)?.assistantOptions : undefined;
  const remembered = chosen?.conversationId === conversationId ? preference : pending ?? preference;
  const policy = settings.data;
  const permitted = !!policy && (!remembered?.model || policy.models.includes(remembered.model)) &&
    (!remembered?.mode || policy.modes.includes(remembered.mode));
  const selection = policy ? {
    model: permitted ? remembered?.model ?? policy.defaultModel : policy.defaultModel,
    mode: permitted ? remembered?.mode ?? policy.defaultMode : policy.defaultMode,
  } : undefined;
  const staleOptions = !!remembered && !!policy && !permitted;
  const unavailableOptions = !!remembered && policy === null;
  const choices = policy && selection && conversationId ? {models:policy.models,modes:policy.modes,selection,onChange:(value:AssistantOptions)=>{
    if (!policy.models.includes(value.model) || !policy.modes.includes(value.mode)) return;
    const next: Partial<AssistantOptions> = {
      ...(!staleOptions && preference ? preference : {}),
      ...(value.model !== selection.model ? {model:value.model} : {}),
      ...(value.mode !== selection.mode ? {mode:value.mode} : {}),
    };
    setChosen({conversationId,value:next});
    try {
      if (next.model || next.mode) sessionStorage.setItem(optionKey(conversationId),JSON.stringify(next));
      else sessionStorage.removeItem(optionKey(conversationId));
    } catch { /* selected for this view */ }
  }} : undefined;
  return {settings,policy,remembered,selection,staleOptions,unavailableOptions,choices};
}
