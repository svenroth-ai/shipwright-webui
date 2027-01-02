import { isChatMode, type AssistantOptions } from "../types/chatWire";
import { decodeApiError } from "./externalApi";

export interface AssistantChatSummary {
  conversationId: string;
  assistantId: string;
  contextId?: string;
  contextRevision?: number;
  revision: number;
  title: string;
  archived: boolean;
  updatedAt: string;
  status: "idle" | "running" | "interrupted";
}
export interface ContextDocument { name: string; text: string }
export interface AssistantChatContext {
  contextId: string;
  revision: number;
  name: string;
  brief: string;
  assistantIds: string[];
  references: string[];
  documents?: ContextDocument[];
  learnings?: {decisionId:string;assistantId:string;text:string}[];
}
export interface AssistantChatTurn {
  turnId: string;
  text: string;
  at: string;
  status: "running" | "completed" | "interrupted";
  reply?: string;
}
export interface AssistantChatList {
  conversations: AssistantChatSummary[];
  contexts: AssistantChatContext[];
  contextDocumentsVersion?: 1;
}
export interface AssistantChatWork {
  conversationId: string;
  requestId: string;
  id: string;
  parent?: string;
  owner: string;
  assignee: string;
  brief: string;
  status: "proposed" | "refused" | "open" | "working" | "returned" | "closed" | "revoked";
  at: string;
  updatedAt: string;
  itemId?: string;
  outputId?: string;
  approvedOutputId?: string;
  proposedOutputId?: string;
  taskId?: string;
  progress?: string;
}
export interface AssistantChatRead {
  conversation: AssistantChatSummary;
  turns: AssistantChatTurn[];
  context?: AssistantChatContext;
  stale: boolean;
  contextHistory: AssistantChatContext[];
  work: AssistantChatWork[];
  targets: string[];
}
export const assistantChatKey = ["assistant-chats"] as const;

async function request<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/org/assistant-chats", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store",
  });
  if (!response.ok) throw await decodeApiError(response);
  return await response.json() as T;
}
export const listAssistantChats = (query?: string, archived?: boolean) => request<AssistantChatList>({ action: "list", ...(query ? { query } : {}), ...(archived ? { archived } : {}) });
export const readAssistantChat = (conversationId: string) => request<AssistantChatRead>({ action: "read", conversationId });
export const renameAssistantChat = (conversationId: string, revision: number, title: string) => request<{ conversation: AssistantChatSummary }>({ action: "rename", conversationId, revision, title });
export const archiveAssistantChat = (conversationId: string, revision: number, archived: boolean) => request<{ conversation: AssistantChatSummary }>({ action: "archive", conversationId, revision, archived });
export const saveAssistantChatContext = (context: AssistantChatContext) => request<{ context: AssistantChatContext }>({ action: "contextSave", contextId:context.contextId, revision:context.revision,name:context.name,brief:context.brief,assistantIds:context.assistantIds,references:context.references,...(context.documents!==undefined?{documents:context.documents}:{}) });

export const refreshAssistantChat = (conversationId: string, revision: number) => request<{conversation: AssistantChatSummary}>({action:"refresh",conversationId,revision});
export const listAssistantWork = () => request<{work: AssistantChatWork[]}>({action:"board"});
export const assignAssistantWork = (conversationId: string, revision: number, requestId: string, target: string, brief: string) => request<{conversation: AssistantChatSummary;work: AssistantChatWork[]}>({action:"assign",conversationId,revision,requestId,target,brief});
export async function recoverAssistantChat(conversationId: string, revision: number): Promise<{conversation: AssistantChatSummary}> {
  const response = await fetch("/api/org/assistant-chats/" + encodeURIComponent(conversationId) + "/recover", {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({revision}),
  });
  if (!response.ok) throw await decodeApiError(response);
  return await response.json();
}

/** Secure UUIDs also work on a private non-HTTPS origin supporting getRandomValues. */
export function assistantChatId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2,"0")).join("");
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
}

export interface AssistantChatPreview {outputId:string;name:string;format:"markdown"|"text";text:string;sha256:string}
export const previewAssistantChatOutput = (conversationId:string,outputId:string)=>request<AssistantChatPreview>({action:"preview",conversationId,outputId});


export interface AssistantChatOptions {
  models: string[];
  modes: AssistantOptions["mode"][];
  defaultModel: string;
  defaultMode: AssistantOptions["mode"];
  adjusted?: boolean;
}

export async function readAssistantChatOptions(assistantId: string): Promise<AssistantChatOptions | null> {
  const response=await fetch(`/api/org/assistant-chats/options/${encodeURIComponent(assistantId)}`,{cache:"no-store"});
  if(response.status===404) return null;
  if(!response.ok) {
    const error=await decodeApiError(response);
    if(error.code==="assistant_chat_options_unsupported") return null;
    throw error;
  }
  const data=await response.json() as Partial<AssistantChatOptions>;
  if(!Array.isArray(data.models)||!data.models.length||data.models.length>32||
     !data.models.every(model=>typeof model==="string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(model))||
     !Array.isArray(data.modes)||!data.modes.length||!data.modes.every(mode=>mode==="dontAsk"||isChatMode(mode))||
     typeof data.defaultModel!=="string"||!data.models.includes(data.defaultModel)||
     (data.defaultMode!=="dontAsk"&&!isChatMode(data.defaultMode))||!data.modes.includes(data.defaultMode)) throw new Error("Invalid assistant chat options");
  return {models:[...new Set(data.models)],modes:[...new Set(data.modes)],defaultModel:data.defaultModel,defaultMode:data.defaultMode,...(data.adjusted===true ? {adjusted:true} : {})};
}
