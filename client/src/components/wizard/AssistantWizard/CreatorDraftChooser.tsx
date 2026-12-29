import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { assistantChatId } from "../../../lib/assistantChatApi";
import { listCreatorDrafts } from "../../../lib/skillCreatorApi";
import { useState } from "react";
import "../../../pages/assistant-chat.css";

export function CreatorDraftChooser({compact=false}:{compact?:boolean}) {
  const drafts=useQuery({queryKey:["assistant-creator-drafts"],queryFn:listCreatorDrafts,retry:false});
  const [newId]=useState(assistantChatId);
  if(!drafts.isSuccess) return null; // Older backend continues to offer the existing wizard.
  return <section className={compact?"assistant-chat-section":"org-card"} aria-label="Assistant Creator">
    <h2>Assistant Creator</h2>
    <p>Discuss a new assistant or continue a saved setup.</p>
    <Link className="btn-primary" to={`/org/new-lead?draft=${newId}`}>New creator conversation</Link>
    {drafts.data?.drafts.map(draft=><p key={draft.draftId??"legacy"}><Link className="btn-outline" to={draft.draftId===null?"/org/new-lead?legacy=1":`/org/new-lead?draft=${draft.draftId}`}>{draft.title || "Saved creator conversation"}</Link></p>)}
  </section>;
}
