import path from "node:path";
import { PASTED_IMAGE_NAME } from "../terminal/image-paste.js";
import { isChatMode, type AssistantOptions } from "../chat/chat-types.js";

function validTools(mode: unknown, tools: unknown) {
  return tools === "native" ? isChatMode(mode) :
    Array.isArray(tools) && !tools.length && (mode === undefined || mode === "dontAsk" || mode === "plan");
}
import { LEAD_ID_RE } from "../external/org/_helpers.js";

export const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const string = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const id = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const assistant = (v: unknown): v is string => typeof v === "string" && LEAD_ID_RE.test(v);
const revision = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const timestamp = (v: unknown): v is string => string(v, 40) && Number.isFinite(Date.parse(v));
const cost = (v:unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const status = (v: unknown): v is "idle" | "running" | "interrupted" => v === "idle" || v === "running" || v === "interrupted";

export interface ConversationScope { assistantId: string; contextId?: string; contextRevision?: number }
export interface ConversationSummary extends ConversationScope { conversationId: string; revision: number; title: string; archived: boolean; updatedAt: string; status: "idle" | "running" | "interrupted" }
export interface ContextDocument { name: string; text: string }
export interface WorkContext { contextId: string; revision: number; name: string; brief: string; assistantIds: string[]; references: string[]; documents?: ContextDocument[]; learnings?: {decisionId:string;assistantId:string;text:string}[] }
export interface ChatWork {
  conversationId: string; requestId: string; id: string; owner: string; assignee: string; brief: string;
  parent?: string;
  approvedOutputId?: string;
  proposedOutputId?: string;
  status: "proposed" | "refused" | "open" | "working" | "returned" | "closed" | "revoked";
  at: string; updatedAt: string; itemId?: string; outputId?: string; taskId?: string; progress?: string;
}
export interface Turn { images?:string[]; turnId: string; text: string; at: string; status: "running" | "completed" | "interrupted"; reply?: string }
export interface ConversationRead { guardedResume?: boolean; conversation: ConversationSummary; turns: Turn[]; stale: boolean; context?: WorkContext; contextHistory: WorkContext[]; work: ChatWork[]; targets: string[]; sessionId: string; sessionCostUsd?: number; cwd: string; policyHash: string }
export interface TurnLaunch { images?:string[]; native?:true; mode?:AssistantOptions["mode"]; guardedResume?: boolean; sessionId: string; sessionCostUsd?: number; policyHash: string; resume: boolean; cwd: string; model: string; appendSystemPrompt: string; maxUsd: number|null; missingReferences: string[] }
export type BrowserRequest = {action:"preview";conversationId:string;outputId:string} | { action: "board" } | { action: "assign"; conversationId: string; revision: number; requestId: string; target: string; brief: string } | { action: "list"; query?: string; archived?: boolean; assistantId?: string } | { action: "read"; conversationId: string } | { action: "rename"; conversationId: string; revision: number; title: string } | { action: "archive"; conversationId: string; revision: number; archived: boolean } | { action: "refresh"; conversationId: string; revision: number } | ({ action: "contextSave" } & WorkContext);

const keys = (raw: Record<string, unknown>, allowed: string[]) => Object.keys(raw).every(key => allowed.includes(key));
function scope(raw: Record<string, unknown>): ConversationScope | null {
  if (!assistant(raw.assistantId)) return null;
  if (raw.contextId === undefined && raw.contextRevision === undefined) return { assistantId: raw.assistantId };
  return id(raw.contextId) && revision(raw.contextRevision) ? {assistantId: raw.assistantId, contextId: raw.contextId, contextRevision: raw.contextRevision} : null;
}
export function summary(raw: unknown): ConversationSummary | null {
  if (!record(raw) || !id(raw.conversationId) || !revision(raw.revision) || !string(raw.title,120) || !timestamp(raw.updatedAt) || typeof raw.archived !== "boolean" || !status(raw.status)) return null;
  const selected = scope(raw);
  return selected ? {...selected, conversationId: raw.conversationId, revision: raw.revision, title: raw.title, archived: raw.archived, updatedAt: raw.updatedAt, status: raw.status} : null;
}
// Mirror Leadwright lib/assistant-chat.ts. Only directory components gain dots.
function reference(v: unknown): v is string {
  return string(v,240) && /^(?:(?:\.?[\p{L}\p{N}_ -]+)(?:\.[\p{L}\p{N}_ -]+)*\/)*[\p{L}\p{N}_ -]+\.(md|txt)$/iu.test(v);
}
function contextDocuments(raw: unknown): ContextDocument[] | null {
  if (!Array.isArray(raw) || raw.length > 12) return null;
  const documents: ContextDocument[] = [];
  const names = new Set<string>();
  let bytes = 0;
  for (const value of raw) {
    if (!record(value) || !keys(value,["name","text"]) || typeof value.name !== "string" ||
        !/^[\p{L}\p{N}_ -]{1,100}\.md$/iu.test(value.name) || value.name !== value.name.normalize("NFC") ||
        value.name.slice(0,-3).trim() !== value.name.slice(0,-3) || /^(context|con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/iu.test(value.name.slice(0,-3)) ||
        typeof value.text !== "string" || value.text.includes("\0") || names.has(value.name.toLowerCase())) return null;
    const size = Buffer.byteLength(value.text,"utf8");
    bytes += size;
    if (size > 16000 || bytes > 48000) return null;
    names.add(value.name.toLowerCase());
    documents.push({name:value.name,text:value.text});
  }
  return documents;
}
function context(raw: unknown): WorkContext | null {
  if (!record(raw) || !id(raw.contextId) || !revision(raw.revision) || !string(raw.name,120) || !raw.name.trim() || !string(raw.brief,6000) || !Array.isArray(raw.assistantIds) || raw.assistantIds.length > 64 || !raw.assistantIds.every(assistant) || !Array.isArray(raw.references) || raw.references.length > 12 || !raw.references.every(reference)) return null;
  const documents = raw.documents === undefined ? undefined : contextDocuments(raw.documents);
  if (documents === null) return null;
  const learned = raw.learnings === undefined ? undefined : realArray(raw.learnings,value=>{
    if(!record(value)||!string(value.decisionId,120)||!assistant(value.assistantId)||!string(value.text,4000)) return null;
    return {decisionId:value.decisionId,assistantId:value.assistantId,text:value.text};
  },1000);
  if(learned===null)return null;
  return { contextId: raw.contextId, revision: raw.revision, name: raw.name, brief: raw.brief, assistantIds: raw.assistantIds, references: raw.references,...(documents !== undefined ? {documents} : {}),...(learned?{learnings:learned}:{}) };
}
function turn(raw: unknown): Turn | null {
  if (!record(raw) || !id(raw.turnId) || !string(raw.text,32000) || !timestamp(raw.at) || !(raw.status === "running" || raw.status === "completed" || raw.status === "interrupted") || raw.reply !== undefined && !string(raw.reply,200000)) return null;
  const images=raw.images;
  if (images!==undefined && (!Array.isArray(images) || !images.length || images.length>10 || !images.every(i=>typeof i==="string" && PASTED_IMAGE_NAME.test(i)))) return null;
  return {...(images ? {images} : {}),turnId: raw.turnId, text: raw.text, at: raw.at, status: raw.status, ...(raw.reply === undefined ? {} : {reply:raw.reply})};
}
function realArray<T>(raw: unknown, parse: (v: unknown) => T | null, limit: number): T[] | null {
  if (!Array.isArray(raw) || raw.length > limit) return null;
  const result: T[] = [];
  for (const value of raw) { const parsed = parse(value); if (parsed === null) return null; result.push(parsed); }
  return result;
}
function work(raw: unknown): ChatWork | null {
  if (!record(raw) || !id(raw.conversationId) || !id(raw.requestId) || !string(raw.id,240) || !assistant(raw.owner) || !assistant(raw.assignee) || !string(raw.brief,2000) || !timestamp(raw.at) || !timestamp(raw.updatedAt)) return null;
  const state = raw.status;
  if (state !== "proposed" && state !== "refused" && state !== "open" && state !== "working" && state !== "returned" && state !== "closed" && state !== "revoked") return null;
  for (const key of ["itemId","outputId","taskId","progress","parent","approvedOutputId","proposedOutputId"]) if (raw[key] !== undefined && !string(raw[key],key === "progress" ? 6000 : 240)) return null;
  return {conversationId:raw.conversationId, requestId:raw.requestId,id:raw.id,owner:raw.owner,assignee:raw.assignee,brief:raw.brief,status:state,at:raw.at,updatedAt:raw.updatedAt,
    ...(typeof raw.proposedOutputId === "string" ? {proposedOutputId:raw.proposedOutputId} : {}),
    ...(typeof raw.approvedOutputId === "string" ? {approvedOutputId:raw.approvedOutputId} : {}),
    ...(typeof raw.parent === "string" ? {parent:raw.parent} : {}),
    ...(typeof raw.itemId === "string" ? {itemId:raw.itemId} : {}),
    ...(typeof raw.outputId === "string" ? {outputId:raw.outputId} : {}),
    ...(typeof raw.taskId === "string" ? {taskId:raw.taskId} : {}),
    ...(typeof raw.progress === "string" ? {progress:raw.progress} : {})};
}
export function parseBrowserRequest(raw: unknown): BrowserRequest | null {
  if (!record(raw)) return null;
  switch (raw.action) {
    case "preview": return keys(raw,["action","conversationId","outputId"]) && id(raw.conversationId) && string(raw.outputId,240) && raw.outputId.trim() ? {action:"preview",conversationId:raw.conversationId,outputId:raw.outputId} : null;
    case "board": return keys(raw,["action"]) ? {action:"board"} : null;
    case "assign": return keys(raw,["action","conversationId","revision","requestId","target","brief"]) && id(raw.conversationId) && revision(raw.revision) && id(raw.requestId) && assistant(raw.target) && string(raw.brief,2000) && raw.brief.trim() ? {action:"assign",conversationId:raw.conversationId,revision:raw.revision,requestId:raw.requestId,target:raw.target,brief:raw.brief} : null;
    case "list": {
      if (!keys(raw,["action","query","assistantId","archived"]) || (raw.query !== undefined && !string(raw.query,240)) || (raw.assistantId !== undefined && !assistant(raw.assistantId)) || (raw.archived !== undefined && typeof raw.archived !== "boolean")) return null;
      return {action:"list", ...(raw.query === undefined ? {} : {query:raw.query}), ...(raw.assistantId === undefined ? {} : {assistantId:raw.assistantId}), ...(raw.archived === undefined ? {} : {archived:raw.archived})};
    }
    case "read": return keys(raw,["action","conversationId"]) && id(raw.conversationId) ? {action:"read",conversationId:raw.conversationId} : null;
    case "rename": return keys(raw,["action","conversationId","revision","title"]) && id(raw.conversationId) && revision(raw.revision) && string(raw.title,120) && raw.title.trim() ? {action:"rename",conversationId:raw.conversationId,revision:raw.revision,title:raw.title} : null;
    case "archive": return keys(raw,["action","conversationId","revision","archived"]) && id(raw.conversationId) && revision(raw.revision) && typeof raw.archived === "boolean" ? {action:"archive",conversationId:raw.conversationId,revision:raw.revision,archived:raw.archived} : null;
    case "refresh": return keys(raw,["action","conversationId","revision"]) && id(raw.conversationId) && revision(raw.revision) ? {action:"refresh",conversationId:raw.conversationId,revision:raw.revision} : null;
    case "contextSave": { const value = context(raw); return value && keys(raw,["action","contextId","revision","name","brief","assistantIds","references","documents"]) ? {action:"contextSave",contextId:value.contextId,revision:value.revision,name:value.name,brief:value.brief,assistantIds:value.assistantIds,references:value.references,...(value.documents!==undefined?{documents:value.documents}:{})} : null; }
    default: return null;
  }
}
export function readConversation(raw: unknown): ConversationRead | null {
  if (!record(raw) || Buffer.byteLength(JSON.stringify(raw),"utf8") > 24*1024*1024 || !id(raw.sessionId) || !string(raw.cwd,4096) || !path.isAbsolute(raw.cwd) || raw.cwd.includes("\0") || !hash(raw.policyHash) || typeof raw.stale !== "boolean") return null;
  const conversation = summary(raw.conversation), turns = realArray(raw.turns,turn,200000), contextHistory = realArray(raw.contextHistory,context,40000);
  const current = raw.context === undefined ? undefined : context(raw.context);
  if (!conversation || !turns || !contextHistory || current === null || (current && current.contextId !== conversation.contextId)) return null;
  const assignments = realArray(raw.work,work,1000);
  if (!assignments || !Array.isArray(raw.targets) || !raw.targets.every(assistant) || raw.targets.length > 128) return null;
  return {conversation, ...(raw.guardedResume === true ? {guardedResume:true} : {}), turns, contextHistory, work:assignments.filter(item => item.conversationId === conversation.conversationId), targets:raw.targets, stale:raw.stale, sessionId:raw.sessionId, ...(cost(raw.sessionCostUsd) ? {sessionCostUsd:raw.sessionCostUsd} : {}), cwd:raw.cwd, policyHash:raw.policyHash, ...(current ? { context:current } : {})};
}
export function assistantOptionsReply(raw:unknown) {
  if (!record(raw) || !Array.isArray(raw.models) || !raw.models.length || raw.models.length>12 ||
      !raw.models.every(m=>typeof m==="string" && /^claude-[a-z0-9-]{1,90}$/.test(m)) ||
      typeof raw.defaultModel!=="string" || !raw.models.includes(raw.defaultModel) || raw.defaultMode!=="dontAsk" ||
      !Array.isArray(raw.modes) || !raw.modes.includes("dontAsk") ||
      !raw.modes.every(m=>m==="dontAsk" || isChatMode(m))) return null;
  return {models:raw.models,modes:raw.modes,defaultModel:raw.defaultModel,defaultMode:raw.defaultMode,...(raw.assistantModelsVersion===1 ? {assistantModelsVersion:1 as const} : {})};
}
export function beginReply(raw: unknown): {conversation: ConversationSummary; turn: Turn; repeated: boolean; launch?: TurnLaunch} | null {
  if (!record(raw) || typeof raw.repeated !== "boolean") return null;
  const conversation = summary(raw.conversation), accepted = turn(raw.turn);
  if (!conversation || !accepted) return null;
  if (raw.repeated) return raw.launch === undefined ? { conversation, turn:accepted, repeated:true } : null;
  const p = raw.launch;
  if (!record(p) || (p.mode !== undefined && p.mode !== "dontAsk" && !isChatMode(p.mode)) || !id(p.sessionId) || !hash(p.policyHash) || typeof p.resume !== "boolean" || !string(p.cwd,4096) || !path.isAbsolute(p.cwd) || p.cwd.includes("\0") || !string(p.model,100) || !/^[a-zA-Z0-9._-]+$/.test(p.model) || !string(p.appendSystemPrompt,81920) || Buffer.byteLength(p.appendSystemPrompt,"utf8") > 81920 || !validTools(p.mode,p.tools) || !(p.maxUsd===null && p.tools==="native" || typeof p.maxUsd==="number" && Number.isFinite(p.maxUsd) && p.maxUsd>0 && p.maxUsd<=0.5) || !Array.isArray(p.missingReferences) || p.missingReferences.length > 12 || !p.missingReferences.every(reference)) return null;
  return {conversation, turn:accepted, repeated:false, launch:{...(p.tools==="native" ? {native:true} : {}),...(p.mode ? {mode:p.mode} : {}),...(p.guardedResume === true ? {guardedResume:true} : {}),sessionId:p.sessionId,...(cost(p.sessionCostUsd) ? {sessionCostUsd:p.sessionCostUsd} : {}),policyHash:p.policyHash,resume:p.resume,cwd:p.cwd,model:p.model,appendSystemPrompt:p.appendSystemPrompt,maxUsd:p.maxUsd,missingReferences:p.missingReferences}};
}
export function viewReply(raw: unknown, request: BrowserRequest): unknown | null {
  if (!record(raw)) return null;
  if(request.action==="preview") return raw.outputId===request.outputId && string(raw.name,240) && (raw.format==="markdown"||raw.format==="text") && string(raw.text,1000000) && Buffer.byteLength(raw.text,"utf8")<=1000000 && hash(raw.sha256) ? {outputId:raw.outputId,name:raw.name,format:raw.format,text:raw.text,sha256:raw.sha256} : null;
  if (request.action === "board") { const assignments = realArray(raw.work,work,1000); return assignments ? {work:assignments} : null; }
  if (request.action === "assign") { const conversation = summary(raw.conversation), assignments = realArray(raw.work,work,1000); return conversation?.conversationId === request.conversationId && assignments ? {conversation,work:assignments.filter(item => item.conversationId === request.conversationId)} : null; }
  if (request.action === "list") {
    const conversations = realArray(raw.conversations,summary,20000), contexts = realArray(raw.contexts,context,40000);
    return conversations && contexts ? { conversations, contexts, ...(raw.contextDocumentsVersion===1?{contextDocumentsVersion:1}:{}) } : null;
  }
  if (request.action === "read") {
    const read = readConversation(raw);
    return read?.conversation.conversationId === request.conversationId ? {conversation:read.conversation, turns:read.turns.slice(-20), stale:read.stale, context:read.context, contextHistory:read.contextHistory,work:read.work,targets:read.targets} : null;
  }
  if (request.action === "contextSave") { const saved = context(raw.context); return saved?.contextId === request.contextId ? { context:saved } : null; }
  const conversation = summary(raw.conversation);
  return conversation?.conversationId === request.conversationId ? {conversation} : null;
}
