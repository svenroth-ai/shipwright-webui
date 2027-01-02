import { sharedPath, sharedRelative } from "../core/leadwright-home-paths.js";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, realpathSync, mkdirSync } from "node:fs";
import path from "node:path";
import { runLeadwrightOperatorCli, type LeadwrightCliOutcome } from "../core/leadwright-cli-client.js";
import { readLeadwrightState } from "../core/leadwright-state-reader.js";
import { beginReply, readConversation, summary, UUID, type ConversationRead, type ConversationScope, type ConversationSummary, type Turn, type TurnLaunch } from "../routes/org-assistant-chat-contract.js";
import { ChatRefusal, type ChatItem } from "./chat-types.js";
import { PASTED_IMAGE_NAME, PASTES_DIR } from "../terminal/image-paste.js";
import { imageInPastes } from "./chat-image-check.js";
import { knownModels } from "./chat-known-models.js";
import type { ChatDeps } from "./chat-deps.js";

const ID_PREFIX = "assistant-conversation:";
export const conversationKey = (id: string) => ID_PREFIX + id;
export const isConversationKey = (key: string) => key.startsWith(ID_PREFIX) && UUID.test(key.slice(ID_PREFIX.length));
const sameScope = (a: ConversationScope, b: ConversationScope) => a.assistantId === b.assistantId && a.contextId === b.contextId && a.contextRevision === b.contextRevision;
interface Binding { token:string; id: string; scope: ConversationScope; read?: ConversationRead; active?: { turnId: string; launch: TurnLaunch; receipt?: ConversationResult }; touched: number }
export interface ConversationResult { status: "completed" | "interrupted"; reply: string; costUsd: number | null; sessionCostUsd?: number }
export interface ConversationOptions { defaults?:ChatDeps["chatDefaults"]; leadsRoot: string; leadwrightCheckoutRoot?: string; run?: typeof runLeadwrightOperatorCli; holder: ChatDeps["sessionHeld"]; isLive: (key: string) => boolean; attached: (key: string) => boolean }

/** A conversation is an operator subject, never a task in the SDK store. No executable policy comes from the browser. */
export class AssistantConversationRuntime {
  private readonly bindings = new Map<string, Binding>();
  constructor(private readonly opts: ConversationOptions) {}
  defaults() { return this.opts.defaults?.(); }
  async currentAuthorization(key:string, trusted:ChatDeps["folderTrust"]):Promise<boolean> {
    const binding=this.bindings.get(key), active=binding?.active;
    if (!binding || !active) return false;
    const read=await this.load(binding.id);
    return !!read && !read.stale && binding.active===active && this.verifyCwd(active.launch) && trusted(active.launch.cwd).trusted && read.sessionId===active.launch.sessionId &&
      read.policyHash===active.launch.policyHash && read.turns.at(-1)?.turnId===active.turnId &&
      read.conversation.status==="running" && sameScope(read.conversation,binding.scope);
  }
  async invoke(chat: object): Promise<LeadwrightCliOutcome> {
    const choices=("action" in chat && chat.action==="options") || "options" in chat;
    const models=choices || ("action" in chat && chat.action==="begin") ? knownModels() : [];
    const original=chat;
    // Resolve only the three supported aliases from initialize. A browser never supplies this list.
    if (models.length) {
      const catalogue=Object.fromEntries(models.filter(({value,model}) =>
        ["sonnet","opus","haiku"].includes(value) && model.startsWith("claude-"+value+"-") &&
        /^claude-[a-z]+-\d{1,2}-\d{1,2}$/.test(model)).map(({value,model})=>[value,model]));
      chat={...chat,catalogue};
    }
    const dispatch=(chat:object,requireChoices:boolean)=>(this.opts.run ?? runLeadwrightOperatorCli)(this.opts.leadwrightCheckoutRoot, ["assistant", "chat"], {
      leadsRoot: this.opts.leadsRoot, input: {chat}, maxOutputBytes:24*1024*1024, requiredCommandUsage:"assistant chat --stdin", requiredAssistantChatVersion:1,
      ...(requireChoices ? {requiredAssistantChatOptionsVersion:1} : {}),
      ...("action" in chat && chat.action === "contextSave" && ("documents" in chat || "assistantIds" in chat && Array.isArray(chat.assistantIds) && chat.assistantIds.length===0) ? {requiredContextDocumentsVersion:1} : {}),
    });
    const outcome=await dispatch(chat,choices || models.length>0);
    // Only a missing marker before authenticated dispatch proves a legacy CLI.
    // Never drop a selection, or retry a turn that could have been admitted.
    if (!choices && models.length && outcome.kind==="transport_failed" && outcome.code==="command_unsupported" &&
        outcome.missingFeature==="assistantChatOptions" && !outcome.outcomeUnknown)
      return dispatch(original,false);
    return outcome;
  }
  private async load(id: string): Promise<ConversationRead | null> {
    const outcome = await this.invoke({action:"read",conversationId:id});
    if (outcome.kind === "refused" && outcome.reply.error?.code === "not-found") return null;
    if (outcome.kind !== "ok") throw new ChatRefusal("session_ended", "Could not verify the saved conversation. Try again.");
    const read = readConversation(outcome.reply.chat);
    if (!read || read.conversation.conversationId !== id) throw new ChatRefusal("session_ended", "Could not verify the saved conversation.");
    return read;
  }
  async bind(id: string, scope: ConversationScope): Promise<string> {
    const key = conversationKey(id);
    const existing = this.bindings.get(key);
    if (existing?.active || (existing && this.opts.isLive(key))) {
      if (!sameScope(scope,existing.scope)) throw new ChatRefusal("invalid_frame", "Conversation scope changed.");
      return key;
    }
    const read = await this.load(id);
    if (read && !sameScope(read.conversation,scope)) throw new ChatRefusal("invalid_frame", "Conversation scope changed.");
    if (!read) {
      const state = readLeadwrightState(this.opts.leadsRoot);
      if (!state.ok || state.state.assistants?.[scope.assistantId]?.status !== "active") throw new ChatRefusal("assistant_task", "This assistant is unavailable.");
    }
    const current = this.bindings.get(key);
    if (current?.active || (current && this.opts.isLive(key))) {
      if (!sameScope(scope,current.scope)) throw new ChatRefusal("invalid_frame", "Conversation scope changed.");
      return key;
    }
    if (!current && this.bindings.size >= 128) {
      const free = [...this.bindings.entries()].filter(([k,b]) => !b.active && !this.opts.isLive(k) && !this.opts.attached(k)).sort((a,b) => a[1].touched-b[1].touched)[0];
      if (!free) throw new ChatRefusal("too_many_chats");
      this.bindings.delete(free[0]);
    }
    const same = current && sameScope(current.scope,scope) &&
      (!current.read || !read || current.read.policyHash===read.policyHash);
    this.bindings.set(key,{token:same ? current.token : randomUUID(),id,scope,read:read ?? undefined,touched:Date.now()});
    return key;
  }
  token(key:string):string|undefined { return this.bindings.get(key)?.token; }
  has(key: string): boolean { return this.bindings.has(key); }
  invalidateRevision(id:string):void {
    const binding=this.bindings.get(conversationKey(id));
    if (binding?.read) binding.read.guardedResume=false;
  }
  // The browser supplies neither the folder nor a session ID. A different
  // assistant or product cannot inherit attachments from an empty draft.
  imageRoot(key:string, create=false):string|undefined {
    const b=this.bindings.get(key);
    if (!b || b.read?.stale || b.read?.conversation.archived) return;
    const scope=createHash("sha256").update(JSON.stringify([b.id,b.scope.assistantId,b.scope.contextId])).digest("hex");
    try {
      let dir=realpathSync(this.opts.leadsRoot);
      for (const name of [sharedRelative(this.opts.leadsRoot, ".assistant-chats"),"attachments",scope,...PASTES_DIR.split(path.sep)]) {
        dir=path.join(dir,name);
        if(create) {
          try { mkdirSync(dir); } catch(err) { if((err as NodeJS.ErrnoException).code!=="EEXIST") throw err; }
        }
        if(!lstatSync(dir).isDirectory() || realpathSync(dir)!==dir) return;
      }
      return path.resolve(dir,"../..");
    } catch { return; }
  }
  retainedImages(key:string):ReadonlySet<string> {
    return new Set(this.bindings.get(key)?.read?.turns.flatMap(t=>t.images ?? []));
  }
  matches(key:string,turnId:string,text:string,images?:string[]):boolean {
    const turn=this.bindings.get(key)?.read?.turns.find(t=>t.turnId===turnId);
    return turn?.text===text && JSON.stringify(turn.images??[])===JSON.stringify(images??[]);
  }
  history(key:string):{items:ChatItem[];older?:{before:number;token:string}} {
    const read=this.bindings.get(key)?.read;
    if(!read)return {items:[]};
    const page=historyPage(read,read.turns.length);
    return {items:page.items,...(page.before!==null?{older:{before:page.before,token:historyToken(read)}}:{})};
  }
  async older(id:string,before:number,token:string):Promise<{items:ChatItem[];before:number|null}|null> {
    const read=await this.load(id);
    if(!read || token!==historyToken(read) || before<1 || before>read.turns.length)return null;
    return historyPage(read,before);
  }
  async begin(key: string, turnId: string, text: string, ownPid?:number, options?:import("./chat-types.js").AssistantOptions, images?:string[]): Promise<TurnLaunch | null> {
    const binding = this.bindings.get(key);
    if (!binding || binding.active || !UUID.test(turnId) || !text.trim() || text.length > 32000 || ((!options || options.mode==="dontAsk") && text.trimStart().startsWith("/"))) throw new ChatRefusal("invalid_frame", "Send a normal message after the previous turn finishes.");
    const names=images?.length ? images : undefined;
    let paths:string[]|undefined;
    if (names) {
      const root=this.imageRoot(key);
      if(!options || options.mode==="dontAsk" || !root || !names.every(n=>PASTED_IMAGE_NAME.test(n)))
        throw new ChatRefusal("image_not_allowed");
      const dir=path.join(root,PASTES_DIR);
      paths=names.map(n=>path.join(dir,n));
      if(!paths.every(p=>imageInPastes(dir,p) && lstatSync(p,{throwIfNoEntry:false})?.isFile()))
        throw new ChatRefusal("image_not_allowed");
    }
    // A new binding has revision zero. For existing sessions only skip a second
    // read when begin can pin the fresh holder check to this exact session.
    const read = binding.read && !binding.read.guardedResume ? await this.load(binding.id) : binding.read;
    if (binding.read && (!read || read.sessionId!==binding.read.sessionId ||
        read.turns.at(-1)?.turnId!==binding.read.turns.at(-1)?.turnId))
      throw new ChatRefusal("session_ended","Conversation history changed. Reconnect before sending.");
    const expected = read?.guardedResume ? {sessionId:read.sessionId,policyHash:read.policyHash} : undefined;
    if (read && (!sameScope(read.conversation,binding.scope) || read.stale || read.conversation.archived || binding.read && binding.read.policyHash!==read.policyHash)) throw new ChatRefusal("session_ended", "Conversation guidance or scope changed. Check the saved conversation.");
    const current = read?.conversation;
    if (read?.turns.some(turn => turn.turnId === turnId && turn.text === text && JSON.stringify(turn.images)===JSON.stringify(names))) {
      binding.read = read;
      return null;
    }
    if (current?.status === "running") throw new ChatRefusal("turn_running", "This conversation already has a pending turn. Recover it if it was interrupted.");
    if (read && (await this.opts.holder(key,read.sessionId,ownPid))) throw new ChatRefusal("session_maybe_live_elsewhere", "The Claude session may still be running.");
    const outcome = await this.invoke({action:"begin",...(names ? {images:names} : {}),...(options ? {options} : {}),...(expected ? {expected} : {}),conversationId:binding.id,turnId,revision:current?.revision ?? 0,text,...binding.scope,...(current?.status === "interrupted" ? {restart:true} : {})});
    if (options && outcome.kind==="refused" && outcome.reply.error?.code==="denied" &&
        outcome.reply.error.reason==="assistant-options-refused")
      throw new ChatRefusal("assistant_options_refused","This model is no longer allowed. Review the available choices.");
    // Refresh only on a subsequent explicit send. Never replay an uncertain turn.
    if (outcome.kind==="refused" && outcome.reply.error?.code==="conflict") this.invalidateRevision(binding.id);
    const result = outcome.kind === "ok" ? beginReply(outcome.reply.chat) : null;
    if (!result || result.conversation.conversationId !== binding.id || !sameScope(result.conversation,binding.scope) || result.turn.turnId !== turnId || result.turn.text !== text) throw new ChatRefusal("session_ended", "The turn could not be authorized or its receipt could not be verified. Check the saved conversation before retrying.");
    if (result.repeated) { binding.read = await this.load(binding.id) ?? undefined; return null; }
    const launch = result.launch!;
    binding.active = {turnId,launch};
    // Keep the durable turn even if start fails. The manager then settles it as interrupted.
    binding.read = {guardedResume:launch.guardedResume,conversation:result.conversation,turns:[...(read?.turns ?? []),result.turn],context:read?.context,contextHistory:read?.contextHistory ?? [],work:read?.work ?? [],targets:read?.targets ?? [],stale:false,sessionId:launch.sessionId,sessionCostUsd:launch.sessionCostUsd,cwd:launch.cwd,policyHash:launch.policyHash};
    if (paths) launch.images=paths;
    return launch;
  }
  async settle(key: string, result: ConversationResult): Promise<boolean> {
    const binding = this.bindings.get(key);
    const turnId = binding?.active?.turnId;
    if (!binding || !turnId) return false;
    binding.active!.receipt = result;
    const outcome = await this.invoke({action:"settle",conversationId:binding.id,turnId,...result});
    const raw = outcome.kind === "ok" ? outcome.reply.chat as {conversation?:unknown;turn?:{turnId?:unknown;status?:unknown}} | undefined : undefined;
    const conversation = summary(raw?.conversation);
    if (!conversation || conversation.conversationId !== binding.id || raw?.turn?.turnId !== turnId || raw.turn.status !== result.status) return false;
    binding.active = undefined;
    if (binding.read) {
      binding.read.conversation = conversation;
      const turn = binding.read.turns.find(t => t.turnId === turnId);
      if (turn) { turn.reply = result.reply; turn.status = result.status; }
    }
    return true;
  }
  async recover(id: string, expectedRevision: number): Promise<ConversationSummary | null> {
    const key = conversationKey(id);
    if (this.opts.isLive(key)) return null;
    const read = await this.load(id);
    const last = read?.turns.at(-1);
    if (!read || read.conversation.revision !== expectedRevision || read.conversation.status !== "running" || last?.status !== "running" || await this.opts.holder(key,read.sessionId) || this.opts.isLive(key)) return null;
    const active = this.bindings.get(key)?.active;
    const receipt = active?.turnId === last.turnId ? active.receipt : undefined;
    const outcome = await this.invoke({action:"settle",conversationId:id,turnId:last.turnId,...(receipt ?? {status:"interrupted",reply:"",costUsd:null})});
    const result = outcome.kind === "ok" ? summary((outcome.reply.chat as {conversation?:unknown})?.conversation) : null;
    if (result?.conversationId === id) this.bindings.delete(key);
    return result;
  }
  verifyCwd(launch: TurnLaunch): boolean {
    try {
      const base = realpathSync(this.opts.leadsRoot);
      const expected = sharedPath(base,".assistant-chats","sessions",launch.sessionId);
      const norm = (p: string) => process.platform === "win32" ? p.toLowerCase() : p;
      if (norm(realpathSync(launch.cwd)) !== norm(expected)) return false;
      for (const dir of [sharedPath(base,".assistant-chats"),sharedPath(base,".assistant-chats","sessions"),expected]) {
        if (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink()) return false;
      }
      return true;
    } catch { return false; }
  }
}
function historyToken(read:ConversationRead):string {
  return createHash("sha256").update(read.conversation.conversationId+":"+(read.turns[0]?.turnId??"")).digest("hex");
}
function historyPage(read:ConversationRead,end:number):{items:ChatItem[];before:number|null} {
  let start=end,bytes=0;
  const pages:ChatItem[][]=[];
  while(start>0) {
    const items=turnItems(read.turns[start-1]);
    const size=Buffer.byteLength(JSON.stringify(items),"utf8");
    if(pages.length>0 && bytes+size>2*1024*1024)break;
    pages.unshift(items);bytes+=size;start--;
  }
  return {items:pages.flat(),before:start>0?start:null};
}
function turnItems(turn: Turn): ChatItem[] {
  const items: ChatItem[] = [{kind:"user", id:turn.turnId, clientId:turn.turnId, text:turn.text, ...(turn.images ? {images:turn.images} : {}), ts:Date.parse(turn.at)}];
  if (turn.reply) items.push({kind:"assistant_text", id:`${turn.turnId}-reply`, text:turn.reply, done:true});
  if (turn.status === "interrupted") items.push({kind:"notice",id:`${turn.turnId}-interrupted`,text:"This turn was interrupted.",level:"warn"});
  if (turn.status === "running") items.push({kind:"notice",id:`${turn.turnId}-pending`,text:"This turn is awaiting a confirmed result.",level:"info"});
  return items;
}

let installed: { conversations: AssistantConversationRuntime; manager: import("./chat-manager.js").ChatManager } | undefined;
export function installAssistantConversations(value: typeof installed) { installed = value; }
export function assistantConversationRuntime() { return installed; }
