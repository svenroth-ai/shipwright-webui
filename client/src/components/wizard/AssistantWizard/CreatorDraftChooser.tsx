import { MenuSelect } from "../../common/MenuSelect";
import { ChevronRight, MessageSquare, Plus, Sparkles } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { assistantChatId } from "../../../lib/assistantChatApi";
import { listCreatorDrafts, creatorDraftLabel, skillCreatorEntry, organizationCreatorEntry } from "../../../lib/skillCreatorApi";
import "../../../pages/assistant-chat.css";

export function CreatorDraftChooser({ compact = false }: { compact?: boolean }) {
  const drafts = useQuery({ queryKey: ["assistant-creator-drafts"], queryFn: listCreatorDrafts, retry: false });
  const [newId] = useState(assistantChatId);
  const [organizationId] = useState(assistantChatId);
  const [expanded, setExpanded] = useState(!compact);
  const [assistant, setAssistant] = useState("");
  const [choosing, setChoosing] = useState(!compact);
  const skillIds = useMemo(() => ({ improve: assistantChatId(), learnings: assistantChatId() }), [assistant]);
  const chart = useOrgChart();
  const assistants = Object.entries(chart.data?.leads ?? {}).filter(([, lead]) => lead.status === "active");
  const selected = assistants.find(([id]) => id === assistant);
  const returnState = compact ? { from: "/chat" } : undefined;
  if (!drafts.isSuccess) return null; // Older backend continues to offer the existing wizard.

  const savedDrafts = drafts.data.drafts.filter(draft => !draft.sourceAssistantId ||
    !draft.savedSkill || chart.data?.leads[draft.sourceAssistantId]?.skill !== draft.savedSkill);
  const draftLinks = savedDrafts.map(draft => {
    const owner = draft.sourceAssistantId;
    const destination = draft.organization&&draft.draftId ? organizationCreatorEntry(draft.draftId) : owner
      ? skillCreatorEntry(owner, draft.draftId, draft.maintenance ? "maintenance" : draft.learningCount === 0 ? "improve" : "learnings")
      : draft.draftId === null ? "/org/new-lead?legacy=1" : `/org/new-lead?draft=${draft.draftId}`;
    return (
      <Link className={compact ? "assistant-chat-topic" : "creator-draft-row"} key={draft.draftId ?? "legacy"} state={returnState} to={destination}>
        {compact && <MessageSquare size={15} aria-hidden="true"/>}<span>{creatorDraftLabel(draft, owner ? chart.data?.leads[owner]?.name : undefined)}</span>
      </Link>
    );
  });
  return (
    <section className={compact ? "assistant-chat-section" : "org-card"} aria-label="Assistant Creator">
      {compact ? (
        <button type="button" className="assistant-chat-choose" aria-label="Assistant Creator" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          <span className="assistant-chat-avatar assistant-chat-avatar-creator" aria-hidden="true"><Sparkles size={18}/></span>
          <strong>Assistant Creator</strong>
          <span aria-label={savedDrafts.length + " conversations"}>{savedDrafts.length}</span>
          <ChevronRight size={16} aria-hidden="true" className={expanded ? "rotate-90" : ""} />
        </button>
      ) : <h2>Assistant Creator</h2>}
      {expanded && (
        <div className={compact ? "assistant-chat-group" : "creator-draft-choices"}>
          {compact && draftLinks}
          {compact && <button type="button" className="assistant-chat-topic assistant-chat-topic-new" aria-expanded={choosing} onClick={() => setChoosing(value=>!value)}><Plus size={16} aria-hidden="true"/> New conversation</button>}
          {choosing && <div className="creator-draft-choices">
          {drafts.data.creatorAdminVersion===1&&<Link className="btn-primary" state={returnState} to={organizationCreatorEntry(organizationId)}>Discuss or manage your team</Link>}
          <p>{drafts.data.sourceDrafts ? "Create an assistant, improve a skill or create one from learnings." : "Discuss a new assistant or continue a saved setup."}</p>
          <Link className={drafts.data.creatorAdminVersion===1?"btn-outline":"btn-primary"} state={returnState} to={`/org/new-lead?draft=${newId}`}>{compact ? "Create an assistant" : "New creator conversation"}</Link>
          {drafts.data.sourceDrafts && assistants.length > 0 && (
            <div className="grid gap-2">
              <label className="grid gap-1">
                Choose an assistant
                <MenuSelect aria-label="Choose an assistant" className="org-control" value={assistant} onChange={nextValue => setAssistant(nextValue)}>
                  <option value="">Select an assistant</option>
                  {assistants.map(([id, lead]) => <option key={id} value={id}>{lead.name}</option>)}
                </MenuSelect>
              </label>
              {selected && (
                <div className="flex flex-wrap gap-2">
                  {selected[1].skill !== "leadwright-observer" && (
                    <Link className="btn-outline" state={returnState} to={skillCreatorEntry(assistant, skillIds.improve, "improve")}>Improve a skill</Link>
                  )}
                  <Link className="btn-outline" state={returnState} to={skillCreatorEntry(assistant, skillIds.learnings, "learnings")}>Create from learnings</Link>
                </div>
              )}
            </div>
          )}
          </div>}
          {!compact && savedDrafts.length > 0 && <h3 className="font-semibold text-sm">Saved conversations</h3>}
          {!compact && draftLinks}
        </div>
      )}
    </section>
  );
}
