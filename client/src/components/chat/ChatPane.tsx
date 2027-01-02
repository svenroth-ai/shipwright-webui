import { organizationUserText } from "../../lib/organizationCreatorText";
import { ConversationDock, ConversationSurface } from "../common/ConversationSurface";
/*
 * ChatPane — the chat of one task, in the place of the terminal (FR-01.86, AC-1..AC-10, E-4, E-5, E-8, E-11).
 *
 * It decides nothing about mounting (components/external/TaskCenterPane.tsx does): socket, feed and
 * dock (notices, the one pending permission, the message field). The message is sent when the
 * server says so: the draft is cleared only when the matching `user` item arrives; an error frame
 * or a lost connection while a send is in flight leaves the draft where it is and shows the reason.
 */
import { useContext, useEffect, useMemo, useRef, useState } from "react";

import { ChatMarkdownContext } from "../external/MarkdownText";
import type { AssistantOptions } from "../../types/chatWire";
import type { ManagedChatChoices } from "./ChatChips";
import { usePrelaunchChoice } from "./usePrelaunchChoice";
import { hasLiveProcess, modeLabel, modelLabel } from "./chatModelMode";
import { ChatComposer } from "./ChatComposer";
import { QueuedTextContext, SwMessagesContext, SwWaitingContext, SW_HELD_TEXT, SW_WAITING_TEXT } from "./swChat";
import { useStopPending } from "./useStopPending";
import { swChatItems } from "./swChatItems";
import { ChatFeed } from "./ChatFeed";
import { ChatNotice } from "./ChatNotice";
import { ChatToolAccess } from "./ChatToolAccess";
import { ChatPermissionCard } from "./ChatPermissionCard";
import { StepSelectionProvider } from "../external/stepDetailSlot";
import { useForgetLostSelection } from "./useForgetLostSelection";
import { pendingPermission } from "./chatGroups";
import { useImagePreviews } from "./chatImages";
import { SwChatPane } from "./SwChatPane";
import { isSwTaskId } from "../../lib/swBoard";
import { useOlderPages } from "./useOlderPages";
import { ChatAppearanceContext, useSharedChatAppearance } from "../../hooks/useChatAppearance";
import { errorText } from "../../lib/chatRefusalText";
import { useChatDraft } from "./useChatDraft";
import { WAITING_TEXT } from "./useArmedSend";
import { LOST_TEXT, WAIT_TEXT, stopTerminal, useChatSend } from "./useChatSend";
import { TakeBackContext, useTakeBack } from "./useTakeBack";
import { useChatSocket, type AssistantConversationScope } from "./useChatSocket";

export interface ChatPaneProps {
  taskId: string;
  /** Explicitly scoped, operator-only skill creation chat. */
  creator?: boolean;
  conversation?: AssistantConversationScope & { assistantName: string; model?: string; choices?: ManagedChatChoices };
  creatorInsert?: { text: string; key: number };
  onCreatorInserted?: () => void;
  onCreatorActivity?: (running: boolean, revision?: number, needsRefresh?: boolean, activity?: string | null) => void;
  onCreatorDraft?: (text: string) => void;
  creatorInitialDraft?: string;
  creatorReconciledText?: string;
  onCreatorRetry?: () => void;
  onCreatorSent?: () => void;
  onCreatorSubmitted?: (text: string, clientId: string, assistantOptions?:AssistantOptions,images?:string[]) => void;
  creatorRecovery?: { text: string; clientId: string; assistantOptions?:AssistantOptions;images?:string[] };
  creatorInputDisabled?: boolean;
  creatorPrompt?: React.ReactNode;
  creatorApproval?:React.ReactNode;
  organizationCreator?:boolean;
  onUseSuggestion?: (text: string) => void;
  suggestionLabel?: string;
  primarySuggestion?: boolean;
  canUseSuggestion?: (text:string)=>boolean;
  presentAssistantText?: (text:string,done:boolean)=>string;
  conversationWork?: React.ReactNode;
  taskState: string;
  /** The pane is visible (another tab of the page may hide it). */
  active: boolean;
  /** Where the pane is shown now ("home" or "mission"); a change makes the feed restore its reading position. */
  place?: string;
  /** The place the pane is in right now; a render can lag one commit behind a move (see ChatFeed). */
  livePlace?: () => string;
  /** The engine refuses this task by design (codex, assistant): the page falls back to the terminal (E-11). */
  onUnsupported: () => void;
  /** What the empty conversation says (E-16); the mount file knows whether a start command is waiting. */
  emptyHint?: string;
  /** Shows this task with the terminal, where Claude asks its own trust question (E-21). */
  onOpenInTerminal?: () => void;
  /** The stored view of the task changed behind this tab (unit 4, R-8): re-read the task so the page follows it. */
  onTaskViewStale?: () => void;
  /** The task was just switched from the terminal (R-1): the "may be live elsewhere" refusal then says why. */
  afterTerminal?: boolean;
}

/**
 * The chat Markdown context is provided ONCE here (R-1): everything Claude wrote that renders as Markdown below this
 * point (replies, plans) gets the chat treatment (remote images become links, code blocks get the copy button), so
 * no chat child can forget it. Permission texts, question texts and notices are plain text and never reach Markdown.
 */
export function ChatPane(props: ChatPaneProps) {
  return (
    <ChatMarkdownContext.Provider value={true}>
      <StepSelectionProvider scope={props.taskId}>
        <ChatPaneBody {...props} />
      </StepSelectionProvider>
    </ChatMarkdownContext.Provider>
  );
}

/** The appearance of this chat: the page's one resolution when it provides it, otherwise its own (E-2, E-3). */
function ChatPaneBody(props: ChatPaneProps) {
  const appearance = useSharedChatAppearance();
  // A mount that changes to another scope must not retain the former
  // socket, permission requests, tool evidence or unsent draft.
  const sessionScope = JSON.stringify([props.taskId,props.creator===true,props.conversation?.assistantId,
    props.conversation?.contextId,props.conversation?.contextRevision]);
  return (
    <ChatAppearanceContext.Provider value={appearance}>
      {isSwTaskId(props.taskId)
        ? <SwChatPane key={props.taskId} taskId={props.taskId} active={props.active} appearance={appearance}
            live={(conversationWork) => <ChatPaneInner key={sessionScope} {...props} conversationWork={conversationWork} appearance={appearance} />} />
        : <ChatPaneInner key={sessionScope} {...props} appearance={appearance} />}
    </ChatAppearanceContext.Provider>
  );
}

function ChatPaneInner({ taskId, taskState, creator = false, conversation, creatorInsert, onCreatorInserted, onCreatorActivity, onCreatorDraft, creatorInitialDraft, creatorReconciledText, onCreatorRetry, onCreatorSent, onCreatorSubmitted, creatorRecovery, creatorInputDisabled, creatorPrompt, creatorApproval, organizationCreator=false, onUseSuggestion, suggestionLabel="Use reply as focus", primarySuggestion, canUseSuggestion, presentAssistantText, conversationWork, active, place, livePlace, onUnsupported, emptyHint, onOpenInTerminal, onTaskViewStale, afterTerminal, appearance }: ChatPaneProps & { appearance: string }) {
  const sock = useChatSocket(taskId, creator, conversation);
  const managed = conversation !== undefined;
  const controlled = creator || managed;
  const { state } = sock;
  const prefix = managed ? "/api/org/assistant-chats" : creator ? "/api/org/skill-creator/chat" : "/api/chat";
  const previews = useImagePreviews(taskId, prefix);
  const draft = useChatDraft(taskId, previews, creatorInitialDraft, managed ? creatorRecovery?.images : undefined);
  const isSw = isSwTaskId(taskId);
  const items = useMemo(() => {
    if (!creator) return state.items;
    const first = state.items.findIndex(item => item.kind === "user");
    return state.items.map((item, index) => organizationCreator&&item.kind==="user"?{...item,text:organizationUserText(item.text)}:index === first && item.kind === "user" && item.text.startsWith("/leadwright-skill-creator ")
      ? { ...item, text: item.text.slice("/leadwright-skill-creator ".length) } : item);
  }, [creator, organizationCreator, state.items]);
  const lastInsertion = useRef<typeof creatorInsert>(undefined);
  useEffect(() => {
    if (creatorInsert && creatorInsert !== lastInsertion.current) {
      lastInsertion.current = creatorInsert;
      draft.setText(current => current ? current + "\n\n" + creatorInsert.text : creatorInsert.text);
      onCreatorInserted?.();
    }
    // The insertion object is the one-time explicit selection, not the changing draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creatorInsert]);
  const olderPages = useOlderPages(taskId, state.olderBefore, state.olderToken, prefix);
  const messages = useContext(SwMessagesContext);
  const stillWaiting = useContext(SwWaitingContext);
  // A 2.0 change: the older pages and the live items are read as one, so a message stands once.
  const { older, rows } = useMemo(() => {
    if (!isSw) return { older: olderPages, rows: items };
    const lists = swChatItems([...olderPages.pages, items], messages, stillWaiting.list, stillWaiting.at);
    return { older: { ...olderPages, pages: lists.slice(0, -1).filter((page) => page.length > 0) }, rows: lists.at(-1)! };
  }, [isSw, olderPages, items, messages, stillWaiting.list, stillWaiting.at]);
  useForgetLostSelection(state.ready, items, older.pages);
  const chat = useChatSend({ taskId, taskState, sock, draft, onUnsupported, onTaskViewStale, afterTerminal, creator: controlled, managed, assistantOptions:conversation?.choices?.selection, onManagedRefusal:onCreatorRetry, onCreatorSent, onCreatorSubmitted, creatorRecovery });
  const { connected, everConnected, closedTask, ready, status, pending, holdUnconfirmed, hasUnconfirmed, waiting, cancelWaiting, problem, setProblem, endedNote, setEndedNote, act, send } = chat;
  const prelaunch=usePrelaunchChoice(taskId,ready && !managed,state.meta,act);
  const bound = chat.managedSubmission?.assistantOptions;
  const policy = conversation?.choices;
  const unavailable = bound && (!policy?.models.includes(bound.model) || !policy.modes.includes(bound.mode));
  const meta=state.meta;
  const effectiveMode=meta?.toolAccess?.restricted ? "dontAsk" : meta?.mode;
  const effective = ready && hasLiveProcess(meta) && meta?.model && effectiveMode
    ? {model:meta.model,mode:effectiveMode} as AssistantOptions : undefined;
  const effectiveKey=effective ? JSON.stringify([taskId,meta?.sessionId,effective]) : "";
  const [chosenFor,setChosenFor]=useState("");
  const selectionKey=policy ? JSON.stringify([effectiveKey,policy.selection]) : "";
  const differs=!!effective && !!policy && (effective.model!==policy.selection.model || effective.mode!==policy.selection.mode);
  const unresolvedChoice=differs && chosenFor!==selectionKey && !chat.managedSubmission;
  const canUseConfirmed=!!effective && !!policy && policy.models.includes(effective.model) && policy.modes.includes(effective.mode);
  const running=status==="running" || status==="starting";
  const stopPending=useStopPending(taskId, isSw, running, problem, connected, stillWaiting.idle);
  const describeOptions=(options:AssistantOptions)=>modelLabel(options.model)+" · "+(options.mode==="dontAsk" ? "Discuss only" : modeLabel(options.mode));
  const shown = conversation && chat.managedSubmission ? {
    ...conversation,
    model: "Original default",
    choices: bound ? { models:[bound.model], modes:[bound.mode], selection:bound, onChange:()=>{} } : undefined,
  } : conversation && policy ? {
    ...conversation,
    choices: running && effective ? {models:[effective.model],modes:[effective.mode],selection:effective,onChange:()=>{}} :
      {...policy,onChange:(value:AssistantOptions)=>{setChosenFor(JSON.stringify([effectiveKey,value]));policy.onChange(value);}},
  } : conversation;
  const takeBack = useTakeBack({ taskId, sock, draft, blocked: pending !== null || chat.hasUnconfirmed || waiting });
  const permission = useMemo(() => pendingPermission(items), [items]);
  const suggestion = useMemo(() => {
    if (!onUseSuggestion || !ready || status !== "idle" || pending || hasUnconfirmed || permission) return;
    for (let index = items.length - 1; index >= 0; index--) {
      const item = items[index];
      if (item.kind === "user" || item.kind === "assistant_text" && (!item.done || item.truncated)) return;
      if (item.kind === "assistant_text" && item.text.trim()) {
        const text=item.text.trim();
        return !canUseSuggestion||canUseSuggestion(text)?text:undefined;
      }
    }
  }, [onUseSuggestion, canUseSuggestion, ready, status, pending, hasUnconfirmed, permission, items]);

  useEffect(() => {
    if (controlled) onCreatorActivity?.(status === "running" || status === "starting", state.meta?.creatorRevision, state.meta?.creatorNeedsRefresh, state.meta?.activity);
  }, [controlled, onCreatorActivity, status, state.meta?.creatorRevision, state.meta?.creatorNeedsRefresh, state.meta?.activity]);

  useEffect(() => {
    if (creatorReconciledText !== undefined) draft.setText(current => current === creatorReconciledText ? "" : current);
    // Only a new durable recovery receipt may clear the field, never a later matching edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creatorReconciledText]);

  useEffect(() => {
    if (controlled) onCreatorDraft?.(draft.text);
  }, [controlled, onCreatorDraft, draft.text]);

  if (sock.connection === "refused" && sock.refusal) {
    return (
      <div className="chat-pane" data-testid="chat-pane" data-chat-appearance={appearance}>
        <div className="chat-refusal" data-testid="chat-refusal" role="alert">
          <h2 className="chat-refusal-title">Chat is not available</h2>
          <p>{sock.refusal.text}</p>
          <button type="button" className="chat-btn chat-btn-primary" onClick={creator && onCreatorRetry ? onCreatorRetry : sock.retry} data-testid="chat-retry">Try again</button>
          {sock.refusal.code === "folder_not_trusted" && onOpenInTerminal && (
            <button type="button" className="chat-btn" onClick={onOpenInTerminal} data-testid="chat-open-terminal">Open in terminal</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <ConversationSurface testId="chat-pane" status={status} appearance={appearance}>
      {/* A 2.0 chat's waiting message is with `sw`: it cannot be taken back. */}
      <QueuedTextContext.Provider value={isSw ? (stillWaiting.stopped ? SW_HELD_TEXT : SW_WAITING_TEXT) : "Waiting for Claude to finish"}>
      <TakeBackContext.Provider value={managed || isSw || organizationCreator ? null : takeBack.api}>
      <ChatFeed
        items={presentAssistantText||organizationCreator?rows.map(item=>item.kind==="assistant_text"&&presentAssistantText?{...item,text:presentAssistantText(item.text,item.done)}:organizationCreator&&item.kind==="user"?{...item,text:organizationUserText(item.text)}:item):rows}
        running={status === "running"}
        loading={!closedTask && !problem ? ((!connected && !everConnected.current) || (connected && !state.ready) ? { text: "Connecting…", id: "chat-connecting" } : status === "starting" ? { text: "Starting Claude Code…", id: "chat-starting" } : pending && status === "idle" ? { text: "Waiting for Claude…", id: "chat-sending" } : undefined) : undefined}
        ready={ready}
        active={active}
        place={place}
        conversationScrollKey={conversation ? taskId : undefined}
        conversationWork={conversationWork}
        livePlace={livePlace}
        emptyHint={emptyHint}
        previews={previews}
        older={organizationCreator?{...older,pages:older.pages.map(page=>page.map(item=>item.kind==="user"?{...item,text:organizationUserText(item.text)}:item.kind==="assistant_text"&&presentAssistantText?{...item,text:presentAssistantText(item.text,item.done)}:item))}:older}
        activity={state.meta?.activity}
        compacting={state.meta?.compacting}
        interrupted={state.meta?.interrupted}
        turnStartedAt={state.meta?.turnStartedAt}
        clockSkew={state.clockSkew}
        background={state.meta?.background}
        onAnswer={(id, answers) => act({ type: "answer", id, answers })}
        onPlan={(id, decision) => act({ type: "plan", id, decision })}
      />
      </TakeBackContext.Provider>
      </QueuedTextContext.Provider>
      <ConversationDock task>
        {creatorPrompt}
        {suggestion && !creatorInputDisabled && <div className="chat-focus-suggestion">
          <button type="button" className={primarySuggestion?"btn-primary min-h-11":"chat-notice-btn"} onClick={() => onUseSuggestion?.(suggestion)}>{suggestionLabel}</button>
        </div>}
        {!organizationCreator&&<ChatToolAccess ready={ready} meta={state.meta} items={items} />}
        {!managed && !isSw && ready && prelaunch.notConfirmed && <div className="chat-notice" data-level="warn" role="status" data-testid="chat-choice-unconfirmed">
          <span className="chat-notice-text">Your earlier model or mode selection has not been confirmed. Review the current selection before sending.</span>
          {prelaunch.canApply && <button type="button" className="chat-notice-btn" onClick={prelaunch.apply}>Apply selection</button>}
          <button type="button" className="chat-notice-btn" onClick={prelaunch.discard}>Use current</button>
        </div>}
        {!connected && everConnected.current && <ChatNotice level="warn" testId="chat-disconnected">Connection lost. Trying to reconnect.{!hasUnconfirmed && (managed ? " Your text stays here until you send again." : " A message you send now goes out once the chat is back.")}</ChatNotice>}
        {closedTask && <ChatNotice testId="chat-task-done">{errorText("task_done")}</ChatNotice>}
        {endedNote && <ChatNotice testId="chat-ended" onDismiss={() => setEndedNote(null)}>{endedNote}</ChatNotice>}
        {takeBack.imagesNote && <ChatNotice testId="chat-take-back-images" onDismiss={takeBack.dismissImagesNote}>{takeBack.imagesNote}</ChatNotice>}
        {waiting && <ChatNotice testId="chat-waiting" action={{ label: "Cancel", testId: "chat-waiting-cancel", onClick: cancelWaiting }}>{WAITING_TEXT}</ChatNotice>}
        {problem && (
          <ChatNotice
            level="error"
            testId="chat-problem"
            onDismiss={() => setProblem(null)}
            action={problem.openTerminal && onOpenInTerminal ? { label: "Open in terminal", testId: "chat-open-terminal-problem", onClick: onOpenInTerminal } : problem.stopTerminal ? { label: "Stop terminal session", testId: "chat-stop-terminal", onClick: () => void stopTerminal(taskId).then((ok) => setProblem(ok ? null : { text: "The terminal session could not be stopped. Use the menu at the top right of the task." })) } : undefined}
          >
            {problem.lost ? (holdUnconfirmed ? WAIT_TEXT : LOST_TEXT) : problem.text}
          </ChatNotice>
        )}
        {creatorApproval}
        {permission && <ChatPermissionCard item={permission} ready={ready} onDecide={(id, decision, remember) => act({ type: "permission", id, decision, ...(remember ? { remember: true } : {}) })} />}
        {managed && differs && !chat.managedSubmission && !running && effective && policy && <div className="chat-notice" data-level={unresolvedChoice?"warn":"info"} role="status" data-testid="chat-managed-choice-mismatch">
          <span className="chat-notice-text">Claude confirmed {describeOptions(effective)}. {unresolvedChoice ? "Review your selected " : "Next message: "}{describeOptions(policy.selection)}.</span>
          {unresolvedChoice && canUseConfirmed && <button type="button" className="chat-notice-btn" onClick={()=>policy.onChange(effective)}>Use confirmed</button>}
          {unresolvedChoice && <button type="button" className="chat-notice-btn" onClick={()=>setChosenFor(selectionKey)}>Use selected</button>}
        </div>}
        {unavailable && !pending && <ChatNotice level="warn" testId="chat-retry-unavailable">The original model or mode is unavailable. Check the conversation before editing your message to start a new turn.</ChatNotice>}
        <ChatComposer
          organizationCreator={organizationCreator}
          unattended={isSw}
          choicesLocked={!!chat.managedSubmission}
          draft={draft}
          dictationScope={taskId}
          dictationActive={active && !closedTask && !creatorInputDisabled}
          creator={creator}
          conversation={shown}
          meta={state.meta}
          commands={state.commands}
          ready={ready && !closedTask}
          canSubmit={!unavailable && !unresolvedChoice && !closedTask && (managed || isSw || !prelaunch.notConfirmed) && (!controlled || (ready && !creatorInputDisabled && (!managed || status !== "running" && status !== "starting")))}
          sending={pending !== null || holdUnconfirmed || waiting}
          focusKey={takeBack.focusKey}
          onSend={send}
          stopPending={stopPending.on}
          onStop={() => { stopPending.press(); act({ type: "stop" }); }}
          onCancelStart={() => act({ type: "end" })}
          onModel={(model) => { if (isSw) act({ type: "set_model", model }); else prelaunch.choose({ type: "set_model", model }); }}
          onMode={(mode) => { if (!isSw) prelaunch.choose({ type: "set_mode", mode }); }}
        />
      </ConversationDock>
    </ConversationSurface>
  );
}
