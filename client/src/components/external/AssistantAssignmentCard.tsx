import { Link } from "react-router-dom";
import { useOrgChart } from "../../hooks/useOrgChart";
import { AssistantPill } from "./TaskCardAssistantPill";
import type { BoardColumn } from "../../lib/boardColumnApi";
import type { AssistantChatWork } from "../../lib/assistantChatApi";

export function assignmentColumn(work: AssistantChatWork): BoardColumn {
  return work.status === "closed" ? "done" : "in_progress";
}
export function assignmentStatus(work: AssistantChatWork): string {
  switch(work.status) {
    case "open": return "Assigned";
    case "working": return "In progress";
    case "returned": return "Returned for review";
    case "closed": return "Completed";
    case "revoked": return "Access revoked";
    case "proposed": return "Waiting for approval";
    case "refused": return "Not accepted";
  }
}
export function AssistantAssignmentCard({work}: {work:AssistantChatWork}) {
  const lead = useOrgChart().data?.leads?.[work.assignee];
  const name = lead?.name ?? "Assistant";
  return <article className="rounded-[10px] border border-[var(--color-border)] bg-white p-3 text-[var(--color-text)]" data-testid={`assistant-assignment-card-${work.id}`}>
    <Link className="line-clamp-3 font-semibold text-sm break-words" to={`/chat/${work.conversationId}`}>{work.brief}</Link>
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <AssistantPill name={name} label={`Responsible assistant: ${name}`}/>
      <span>{assignmentStatus(work)}</span>
    </div>
    <p className="mt-2 text-xs">Assistant assignment · Open conversation</p>
  </article>;
}
