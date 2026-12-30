import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BriefcaseBusiness, Check, ChevronDown, ChevronRight, Ellipsis, MessageSquare, Plus, PanelRight, Search, SquarePen } from "lucide-react";
import { ChatPane } from "../components/chat/ChatPane";
import { useOrgChart } from "../hooks/useOrgChart";
import { useShowOrg } from "../hooks/useShowOrg";
import { assistantChatId, assistantChatKey, archiveAssistantChat, listAssistantChats, readAssistantChat, readAssistantChatOptions, renameAssistantChat, refreshAssistantChat, recoverAssistantChat, type AssistantChatSummary, type AssistantChatContext } from "../lib/assistantChatApi";
import { SegmentedControl } from "../components/common/SegmentedControl";
import { isChatMode, type AssistantOptions } from "../types/chatWire";
import { FormDialog } from "../components/common/FormDialog";
import { CreatorDraftChooser } from "../components/wizard/AssistantWizard/CreatorDraftChooser";
import { ContextEditor, ConversationWork, ConversationWorkUpdates } from "./AssistantChatWork";
import "./assistant-chat.css";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join("");
const draftKey = (id: string) => `assistant-chat-draft:${id}`;
function readDraft(id: string): string {
  try { return sessionStorage.getItem(draftKey(id)) ?? ""; } catch { return ""; }
}
function saveDraft(id: string, text: string) {
  try { if (text) sessionStorage.setItem(draftKey(id), text); else sessionStorage.removeItem(draftKey(id)); } catch { /* the current editor still retains text */ }
}
function submittedKey(id: string) { return `assistant-chat-submitted:${id}`; }
function submitted(id: string): {text: string; clientId: string; assistantOptions?:AssistantOptions; images?:string[]} | undefined {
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
function rememberSubmitted(id: string, text: string, clientId: string, assistantOptions?:AssistantOptions,images?:string[]) {
  try {
    sessionStorage.setItem(submittedKey(id), JSON.stringify({text,clientId,assistantOptions,images}));
    if(assistantOptions) sessionStorage.setItem(optionKey(id),JSON.stringify(assistantOptions));
  } catch { /* keep the current input */ }
}
function forgetSubmitted(id: string) {
  try { sessionStorage.removeItem(submittedKey(id)); } catch { /* current input is still available */ }
}
function optionKey(id:string) { return "assistant-chat-options:" + id; }
function savedOptions(id:string):AssistantOptions | undefined {
  try {
    const value=JSON.parse(sessionStorage.getItem(optionKey(id)) ?? "null");
    if(value && typeof value.model==="string" && (value.mode==="dontAsk"||isChatMode(value.mode))) return value;
  } catch { /* defaults come from current assistant policy */ }
  return undefined;
}
function chatLink(id: string, assistantId?: string, context?: AssistantChatContext) {
  const params = new URLSearchParams();
  if (assistantId) params.set("assistant", assistantId);
  if (context) { params.set("context", context.contextId); params.set("contextRev", String(context.revision)); }
  return `/chat/${encodeURIComponent(id)}${params.size ? `?${params}` : ""}`;
}

export default function AssistantChatPage() {
  const navigate = useNavigate();
  const { conversationId } = useParams();
  const [params] = useSearchParams();
  const requestedAssistant = params.get("assistant");
  const showOrg = useShowOrg();
  const chart = useOrgChart();
  const assistants = useMemo(() => Object.entries(chart.data?.leads ?? {}).filter(([, lead]) => lead.status === "active"), [chart.data]);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"recent" | "assistants">(requestedAssistant ? "assistants" : "recent");
  const [expanded, setExpanded] = useState<string | null>(requestedAssistant);
  const [archived, setArchived] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [selectedAssistant, setSelectedAssistant] = useState("");
  const [selectedContext, setSelectedContext] = useState("");
  const [menu, setMenu] = useState(false);
  const [viewer, setViewer] = useState(false);
  const [assignRequest,setAssignRequest]=useState<number>();
  const [requestedPreview,setRequestedPreview]=useState<string>();
  const [running, setRunning] = useState(false);
  const [contextEditor, setContextEditor] = useState<{value?:AssistantChatContext} | null>(null);
  const namedAssistants = assistants.map(([id,lead]) => ({id,name:lead.name}));
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const qc = useQueryClient();
  const list = useQuery({ queryKey: [...assistantChatKey,"list",query,archived], queryFn: () => listAssistantChats(query,archived), enabled: showOrg, retry: false, refetchInterval: 30_000 });
  const saved = list.data?.conversations.find(chat => chat.conversationId === conversationId);
  const read = useQuery({ queryKey: [...assistantChatKey,"read",conversationId], queryFn: () => readAssistantChat(conversationId!), enabled: showOrg && !!conversationId, retry: false, refetchInterval: 30_000 });
  const chat = read.data?.conversation ?? saved;
  const assistantId = chat?.assistantId ?? requestedAssistant;
  const assistant = assistants.find(([id]) => id === assistantId)?.[1];
  const settings = useQuery({queryKey:[...assistantChatKey,"options",assistantId],queryFn:()=>readAssistantChatOptions(assistantId!),enabled:!!assistantId && !!conversationId,retry:false});
  const [chosen,setChosen]=useState<{conversationId:string; value:AssistantOptions}>();
  const remembered=conversationId ? (chosen?.conversationId===conversationId ? chosen.value : savedOptions(conversationId)) ?? submitted(conversationId)?.assistantOptions : undefined;
  const policy=settings.data;
  const rememberedAllowed=!!remembered && !!policy && policy.models.includes(remembered.model) && policy.modes.includes(remembered.mode);
  const selection=policy ? (rememberedAllowed ? remembered! : {model:policy.defaultModel,mode:policy.defaultMode}) : undefined;
  const staleOptions=!!remembered && !!policy && !rememberedAllowed;
  const unavailableOptions=!!remembered && policy===null;
  const choices=policy && selection && conversationId ? {models:policy.models,modes:policy.modes,selection,onChange:(value:AssistantOptions)=>{
    setChosen({conversationId,value});
    try {sessionStorage.setItem(optionKey(conversationId),JSON.stringify(value));}catch { /* selected for this view */ }
  }} : undefined;

  useEffect(() => { if (assistantId) setExpanded(assistantId); }, [assistantId]);
  const contextId = chat?.contextId ?? params.get("context") ?? undefined;
  const contextRevision = chat?.contextRevision ?? (params.has("contextRev") ? Number(params.get("contextRev")) : undefined);
  const context = read.data?.context ?? list.data?.contexts.find(item => item.contextId === contextId);
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: assistantChatKey }), [qc]);
  const onActivity = useCallback((active: boolean) => { setRunning(active); if (!active) refresh(); }, [refresh]);
  const mutation = useMutation({ mutationFn: (action: "rename" | "archive" | "restore") => {
    if (!chat) throw new Error("Conversation unavailable");
    return action === "rename" ? renameAssistantChat(chat.conversationId, chat.revision, nameDraft.trim()) : archiveAssistantChat(chat.conversationId, chat.revision, action === "archive");
  }, onSuccess: () => { refresh(); setRenaming(false); setMenu(false); } });

  const recovery = useMutation({ mutationFn: (action: "refresh" | "recover") => {
    if (!chat) throw new Error("Conversation unavailable");
    return action === "refresh" ? refreshAssistantChat(chat.conversationId,chat.revision) : recoverAssistantChat(chat.conversationId,chat.revision);
  }, onSuccess: data => {
    void qc.resetQueries({queryKey:[...assistantChatKey,"read",data.conversation.conversationId],exact:true});
    refresh();
  }});
  useEffect(() => { setMenu(false); setViewer(false); setRenaming(false); setRunning(false); setAssignRequest(undefined); setRequestedPreview(undefined); }, [conversationId]);
  // A profile link resumes the only existing conversation or opens the assistant group. New chats require an explicit action.
  useEffect(() => {
    if (conversationId || !requestedAssistant || !list.isSuccess || query || archived) return;
    const matches = list.data.conversations.filter(item => item.assistantId === requestedAssistant);
    if (matches.length === 1) navigate(chatLink(matches[0].conversationId), { replace: true });
    if (matches.length !== 1) { setMode("assistants"); setExpanded(requestedAssistant); }
  }, [conversationId, requestedAssistant, list.data, list.isSuccess, query, archived, navigate, assistants]);

  function choose(id = requestedAssistant ?? "") {
    setSelectedAssistant(id); setSelectedContext(""); setChoosing(true);
  }
  function begin() {
    if (!selectedAssistant) return;
    const choice = list.data?.contexts.find(item => item.contextId === selectedContext && item.assistantIds.includes(selectedAssistant));
    if (selectedContext && !choice) return;
    navigate(chatLink(assistantChatId(), selectedAssistant, choice));
    setChoosing(false);
  }
  const open = (item: AssistantChatSummary) => navigate(chatLink(item.conversationId));
  const visible = list.data?.conversations ?? [];
  const contextOptions = list.data?.contexts.filter(item => item.assistantIds.includes(selectedAssistant)) ?? [];
  const contextChanged = !!read.data?.stale || (contextId !== undefined && (!context || context.revision !== contextRevision));
  const renderRow = (item: AssistantChatSummary) => {
    const lead = assistants.find(([id]) => id === item.assistantId)?.[1];
    const name = lead?.name ?? "Assistant";
    return <button key={item.conversationId} type="button" className="assistant-chat-row" aria-current={conversationId === item.conversationId ? "page" : undefined} onClick={() => open(item)}>
      <span className="assistant-chat-avatar" data-stage={lead?.stage} aria-hidden="true">{initials(name)}</span>
      <span className="assistant-chat-row-info"><strong>{item.title}</strong><span>{name}{item.status === "running" ? " · Working" : item.status === "interrupted" ? " · Interrupted" : ""}</span></span>
      <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time>
    </button>;
  };

  if (!showOrg) return <div className="assistant-chat-list"><h1>Chats</h1><p>Set up Leadwright to chat with your assistants.</p><Link to="/org">Go to Org</Link></div>;
  return <div className={`assistant-chat-layout${conversationId ? " has-conversation" : ""}${viewer ? " has-viewer" : ""}`} data-testid="assistant-chat-page">
    <aside className="assistant-chat-list" aria-label="Conversations">
      <header><h1>Chats</h1><button type="button" className="btn-primary" onClick={() => choose()}><SquarePen size={17} aria-hidden="true"/> New chat</button></header>
      <label className="assistant-chat-search"><Search size={16} aria-hidden="true"/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search chats" aria-label="Search chats" /></label>
      <SegmentedControl options={[{value:"recent",label:"Recent"},{value:"assistants",label:"Assistants"}]} value={mode} onChange={setMode} label="View chats" />
      <div className="assistant-chat-list-body">
        <CreatorDraftChooser compact/>
        {list.isPending && <p role="status">Loading chats…</p>}
        {list.isError && <div role="alert"><p>Couldn't load chats. Check your Leadwright connection.</p><button type="button" onClick={() => void list.refetch()}>Try again</button></div>}
        {mode === "recent" ? visible.map(renderRow) : assistants.map(([id, lead]) => {
          const conversations = visible.filter(item => item.assistantId === id);
          const opened = expanded === id || Boolean(query && conversations.length);
          if (query && !conversations.length && !lead.name.toLowerCase().includes(query.toLowerCase())) return null;
          return <section key={id} className="assistant-chat-section">
            <button type="button" className="assistant-chat-choose" aria-expanded={opened} onClick={() => setExpanded(opened ? null : id)}>
              <span className="assistant-chat-avatar" data-stage={lead.stage} aria-hidden="true">{initials(lead.name)}</span>
              <strong>{lead.name}</strong><span aria-label={conversations.length + " conversations"}>{conversations.length}</span>
              {opened ? <ChevronDown size={16} aria-hidden="true"/> : <ChevronRight size={16} aria-hidden="true"/>}
            </button>
            {opened && <div className="assistant-chat-group">
              {conversations.map(item => <button key={item.conversationId} type="button" className="assistant-chat-topic" aria-current={conversationId === item.conversationId ? "page" : undefined} onClick={() => open(item)}>
                <MessageSquare size={15} aria-hidden="true"/><span>{item.title}</span>
                {item.status === "running" && <small>Working</small>}
                {item.status === "interrupted" && <small>Interrupted</small>}
              </button>)}
              {!archived && <button type="button" className="assistant-chat-topic assistant-chat-topic-new" onClick={() => choose(id)}><Plus size={16} aria-hidden="true"/> New conversation</button>}
            </div>}
          </section>;
        })}
        {list.isSuccess && visible.length === 0 && mode === "recent" && <p className="assistant-chat-empty">{query ? "No matching chats." : "Start a conversation with one of your assistants."}</p>}
      </div>
      <button type="button" className="assistant-chat-archive-toggle" onClick={()=>setContextEditor({})}>New context</button>
      <button type="button" className="assistant-chat-archive-toggle" aria-pressed={archived} onClick={() => setArchived(value => !value)}>{archived ? "Show active chats" : "Archived chats"}</button>
    </aside>
    <section className="assistant-chat-main" aria-label="Conversation">
      {conversationId && assistantId ? <>
        <header className="assistant-chat-heading">
          <Link className="assistant-chat-tool assistant-chat-back" to="/chat" aria-label="Back to chats"><ArrowLeft size={20}/></Link>
          <Link className="assistant-chat-identity" to={`/org/assistants/${encodeURIComponent(assistantId)}`} aria-label={`Open ${assistant?.name ?? "assistant"} profile`}><span className="assistant-chat-avatar" data-stage={assistant?.stage} aria-hidden="true">{initials(assistant?.name ?? "Assistant")}</span><span><h2 title={chat?.title}>{chat?.title ?? "New conversation"}</h2><small>{assistant?.name ?? "Assistant"}{assistant?.stage ? " · " + assistant.stage[0].toUpperCase() + assistant.stage.slice(1) : ""}</small></span></Link>
          {!!read.data?.targets.length && !read.data.stale && !chat?.archived && <button type="button" className="assistant-chat-tool" aria-label="Assign work from conversation" onClick={()=>{setRequestedPreview(undefined);setViewer(true);setAssignRequest(Date.now());}}><BriefcaseBusiness size={18}/></button>}
          {read.data && <button type="button" className="assistant-chat-tool" aria-label="Open conversation details" aria-expanded={viewer} onClick={() => {setAssignRequest(undefined);setRequestedPreview(undefined);setViewer(v => !v);}}><PanelRight size={19}/></button>}
          {chat && <button type="button" className="assistant-chat-tool" aria-label="Conversation actions" aria-expanded={menu} onClick={() => setMenu(v => !v)}><Ellipsis size={20}/></button>}
        </header>
        {menu && chat && <div className="assistant-chat-menu"><button type="button" onClick={() => { setNameDraft(chat.title); setRenaming(true); setMenu(false); }}>Rename</button><button type="button" disabled={mutation.isPending || chat.status === "running"} onClick={() => mutation.mutate(chat.archived ? "restore" : "archive")}>{chat.archived ? "Restore" : "Archive"}</button></div>}
        {mutation.isError && <p role="alert">Couldn't update this conversation. Try again.</p>}
        {contextId && <div className="assistant-chat-context">Context: {context?.name ?? "Unavailable"}</div>}
        {contextChanged && <div className="assistant-chat-context" role="alert">Guidance or access has changed. Review the current context and start a new Claude session in this conversation. <button className="btn-secondary" type="button" disabled={recovery.isPending || running || chat?.archived} onClick={() => recovery.mutate("refresh")}>Update guidance</button></div>}
        {chat?.status === "running" && !running && read.data && <div className="assistant-chat-context"><button type="button" className="btn-secondary" disabled={recovery.isPending} onClick={() => recovery.mutate("recover")}>Recover interrupted turn</button></div>}
        {recovery.isError && <p className="assistant-chat-context" role="alert">Could not verify that the conversation is safe to update. Wait for the previous turn to finish and try again.</p>}
        {policy?.adjusted && !remembered && <div className="assistant-chat-context" role="status">Your chat defaults are unavailable here. Check the permitted model and mode before sending.</div>}
        {settings.isError && <div className="assistant-chat-context" role="alert">Could not verify model and permission choices. <button type="button" onClick={()=>void settings.refetch()}>Check again</button></div>}
        {unavailableOptions && <div className="assistant-chat-context" role="alert">This runtime cannot verify your saved model choice. Reconnect to an updated runtime to continue with those settings.</div>}
        {staleOptions && <div className="assistant-chat-context" role="alert">The previous model or permission choice is no longer available. Select an available choice before sending. <button type="button" onClick={()=>{if(selection)choices?.onChange(selection);}}>Use current default</button></div>}
        {assistant ? <ChatPane key={conversationId + ":" + (contextRevision ?? "") + ":" + (contextChanged ? "stale" : "current")} taskId={conversationId} taskState={chat?.archived ? "done" : "active"} active={!viewer} conversation={{ assistantId, assistantName: assistant.name, contextId, contextRevision,choices }} conversationWork={read.data && <ConversationWorkUpdates work={read.data.work} assistants={namedAssistants} openDetails={()=>{setAssignRequest(undefined);setRequestedPreview(undefined);setViewer(true);}} openResult={outputId=>{setAssignRequest(undefined);setRequestedPreview(outputId);setViewer(true);}}/>} creatorInitialDraft={readDraft(conversationId)} creatorRecovery={submitted(conversationId)} onCreatorSubmitted={(text,clientId,assistantOptions,images) => rememberSubmitted(conversationId,text,clientId,assistantOptions,images)} onCreatorSent={() => forgetSubmitted(conversationId)} creatorInputDisabled={contextChanged || recovery.isPending || settings.isPending || settings.isError || staleOptions || unavailableOptions} onCreatorDraft={text => saveDraft(conversationId,text)} onCreatorActivity={onActivity} onCreatorRetry={refresh} onUnsupported={() => undefined} emptyHint="Ask a question or discuss an idea with your assistant."/> : <p className="assistant-chat-empty" role="status">{chart.isPending || read.isPending && !requestedAssistant ? "Loading conversation…" : "This assistant is unavailable."}</p>}
      </> : <div className="assistant-chat-empty"><MessagesEmpty/><h2>Choose a chat</h2><p>Talk with your assistants or start a new conversation.</p><button type="button" className="btn-primary" onClick={() => choose()}>New chat</button></div>}
    </section>
    {viewer && read.data && <aside className={`assistant-chat-viewer${requestedPreview?" is-result":""}`}>{!requestedPreview && <><header><h2>Conversation details</h2><button type="button" aria-label="Close details" onClick={() => {setAssignRequest(undefined);setRequestedPreview(undefined);setViewer(false);}}>Close</button></header><p>{context?.brief || "No product or work context selected."}</p>{context?.references.map(reference => <p key={reference}>{reference}</p>)}{context?.learnings?.length ? <section><h3>Confirmed context learnings</h3>{context.learnings.map(learning=><p key={learning.decisionId}>{learning.text}</p>)}</section>:null}{context && <button type="button" onClick={()=>setContextEditor({value:list.data?.contexts.find(item=>item.contextId===context.contextId) ?? context})}>Edit context</button>}</>}<ConversationWork key={read.data.conversation.conversationId} requestAssignment={assignRequest} requestPreview={requestedPreview} onPreviewChange={outputId=>{setRequestedPreview(outputId);if(!outputId)setViewer(false);}} read={read.data} assistants={namedAssistants} changed={refresh}/></aside>}
    {choosing && <FormDialog ground="leadwright" className="fixed left-1/2 top-1/2 z-50 w-[min(32rem,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white shadow-xl" open onOpenChange={setChoosing} title="New chat" subtitle="Choose an assistant and, optionally, a product or work context." testId="assistant-chat-new"><div className="assistant-chat-new-fields"><label>Assistant<select value={selectedAssistant} onChange={e => { setSelectedAssistant(e.target.value); setSelectedContext(""); }}><option value="">Choose an assistant</option>{assistants.map(([id,lead]) => <option value={id} key={id}>{lead.name}</option>)}</select></label><label>Context (optional)<select value={selectedContext} onChange={e => setSelectedContext(e.target.value)}><option value="">No context</option>{contextOptions.map(item => <option key={item.contextId} value={item.contextId}>{item.name}</option>)}</select></label><button type="button" className="btn-primary" disabled={!selectedAssistant} onClick={begin}>Continue <Check size={15}/></button></div></FormDialog>}
    {contextEditor && <ContextEditor context={contextEditor.value} assistants={namedAssistants} onClose={()=>setContextEditor(null)} onSaved={saved=>{refresh();setContextEditor(null);if(choosing && saved.assistantIds.includes(selectedAssistant))setSelectedContext(saved.contextId);}}/>}
    {renaming && <FormDialog ground="leadwright" className="fixed left-1/2 top-1/2 z-50 w-[min(32rem,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white shadow-xl" open onOpenChange={setRenaming} title="Rename chat" subtitle="Enter a name for this conversation." testId="assistant-chat-rename"><form className="assistant-chat-new-fields" onSubmit={e => { e.preventDefault(); mutation.mutate("rename"); }}><label>Chat name<input value={nameDraft} onChange={e => setNameDraft(e.target.value)} maxLength={120}/></label>{mutation.isError && <p role="alert">Couldn't rename the chat. Try again.</p>}<button className="btn-primary" disabled={nameDraft.trim() === "" || mutation.isPending}>Save name</button></form></FormDialog>}
  </div>;
}
function MessagesEmpty() { return <SquarePen size={28} aria-hidden="true"/>; }
