import { useQuery } from "@tanstack/react-query";
import { assistantChatKey, listAssistantWork } from "../../../lib/assistantChatApi";
import { assignmentStatus } from "../../external/AssistantAssignmentCard";
import { Link } from "react-router-dom";
import { useExternalTasks } from "../../../hooks/useExternalTasks";
import { resolveBoardColumn } from "../../../lib/boardColumnApi";
import { assistantOwner } from "../../../lib/assistantOwner";
import { ProfileRowContent, Sheet, SheetNote } from "./assistantBits";
import { ClipboardList } from "lucide-react";
import type { ExternalTask } from "../../../lib/externalApi";

export function assignedOpenTasks(tasks: ExternalTask[], id: string) {
  return tasks.filter(task => assistantOwner(task)?.id === id && task.state !== "done" && resolveBoardColumn(task) !== "done");
}

const stateLabel: Record<ExternalTask["state"], string> = {draft:"Draft",awaiting_external_start:"Waiting to start",active:"Active",idle:"Idle",jsonl_missing:"Session unavailable",launch_failed:"Start failed",done:"Done"};

export function AssistantCurrentTasks({ id }: { id: string }) {
  const tasks = useExternalTasks();
  const work = useQuery({queryKey:[...assistantChatKey,"board"],queryFn:listAssistantWork,retry:false,refetchInterval:30_000});
  const mine = assignedOpenTasks(tasks.data ?? [], id);
  const assignments = (work.data?.work ?? []).filter(item=>item.assignee === id &&
    (!item.taskId || !tasks.data?.some(task=>task.taskId===item.taskId)) &&
    ["open","working","returned","revoked"].includes(item.status));
  const active = mine.filter(task => task.state === "active" || resolveBoardColumn(task) === "in_progress");
  const assigned = mine.filter(task => !active.includes(task));
  const rows = [
    {title:"In progress",tasks:active,work:assignments.filter(item=>item.status==="working"||item.status==="returned")},
    {title:"Assigned",tasks:assigned,work:assignments.filter(item=>item.status==="open")},
    {title:"Blocked",tasks:[],work:assignments.filter(item=>item.status==="revoked")}
  ];
  return <Sheet title="Current tasks" testId="assistant-current-tasks" bare caption={<Link to="/" className="assistant-summary-link">View board</Link>}>
    {tasks.isLoading && <SheetNote testId="assistant-tasks-loading">Loading tasks…</SheetNote>}
    {tasks.isError && <div role="alert" className="org-row">Could not load current tasks. <button type="button" className="btn-secondary" onClick={() => void tasks.refetch()}>Try again</button></div>}
    {!tasks.isLoading && !tasks.isError && !work.isPending && !work.isError && mine.length === 0 && assignments.length === 0 && <SheetNote testId="assistant-tasks-empty">No current Board tasks.</SheetNote>}
    {work.isError && <div className="org-row" role="status">Assistant assignments could not be loaded. <button type="button" className="btn-secondary" onClick={()=>void work.refetch()}>Try again</button></div>}
    {rows.map(group => group.tasks.length + group.work.length > 0 && <div key={group.title} data-task-group={group.title}>
      <h3 className="assistant-task-group">{group.title} · {group.tasks.length+group.work.length}</h3>
      {group.tasks.slice(0, 5).map(task => <Link key={task.taskId} className="assistant-summary-row assistant-task-row" to={`/tasks/${encodeURIComponent(task.taskId)}`}><ProfileRowContent icon={ClipboardList} title={task.title} end={group.title === "In progress" ? "In progress" : task.state === "draft" ? "Assigned" : stateLabel[task.state]} /></Link>)}
      {group.work.slice(0,Math.max(0,5-group.tasks.length)).map(item=><Link key={item.id} className="assistant-summary-row assistant-task-row" to={`/chat/${encodeURIComponent(item.conversationId)}`}><ProfileRowContent icon={ClipboardList} title={item.brief} end={assignmentStatus(item)} /></Link>)}
      {group.tasks.length+group.work.length > 5 && <SheetNote testId="assistant-tasks-more">{group.tasks.length+group.work.length-5} more on the Board</SheetNote>}
    </div>)}
  </Sheet>;
}
