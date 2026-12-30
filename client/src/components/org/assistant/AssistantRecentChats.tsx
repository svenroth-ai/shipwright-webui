import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { assistantChatKey, listAssistantChats } from "../../../lib/assistantChatApi";
import { ProfileRowContent, Sheet, SheetNote } from "./assistantBits";
import { MessageSquare } from "lucide-react";

export function AssistantRecentChats({ id, active }: { id: string; active: boolean }) {
  const { state } = useLocation();
  const chats = useQuery({ queryKey: [...assistantChatKey,"list","",false], queryFn: () => listAssistantChats(), retry: false });
  const conversations = chats.data?.conversations.filter(chat => chat.assistantId === id).slice(0, 3) ?? [];
  return <Sheet title="Recent conversations" testId="assistant-recent-chats" bare studio caption={<Link to={active ? "/chat" : "?tab=settings&setting=status"} state={state} replace={!active} className="assistant-summary-link">{active ? "All chats" : "Review status"}</Link>}>
    {chats.isPending && <SheetNote testId="assistant-chats-loading">Loading conversations…</SheetNote>}
    {chats.isError && <div className="org-row" role="alert">Could not load conversations. <button type="button" className="btn-secondary" onClick={() => void chats.refetch()}>Try again</button></div>}
    {chats.isSuccess && !conversations.length && <SheetNote testId="assistant-chats-empty">No conversations yet.</SheetNote>}
    {conversations.map(chat => active ? <Link key={chat.conversationId} className="assistant-summary-row" to={`/chat/${encodeURIComponent(chat.conversationId)}`}><ProfileRowContent icon={MessageSquare} title={chat.title} /></Link> : <Link key={chat.conversationId} className="assistant-summary-row" to="?tab=settings&setting=status" state={state} replace><ProfileRowContent icon={MessageSquare} title={chat.title} description="Activate to continue" /></Link>)}
  </Sheet>;
}
