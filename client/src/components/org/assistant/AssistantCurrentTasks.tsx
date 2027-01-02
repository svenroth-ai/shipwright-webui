import { useQuery } from "@tanstack/react-query";
import { assistantChatKey, listAssistantWork, type AssistantChatWork } from "../../../lib/assistantChatApi";
import { assignmentStatus } from "../../external/AssistantAssignmentCard";
import { Link } from "react-router-dom";
import { useExternalTasks } from "../../../hooks/useExternalTasks";
import { resolveBoardColumn } from "../../../lib/boardColumnApi";
import { assistantOwner } from "../../../lib/assistantOwner";
import { ProfileRowContent, Sheet, SheetNote } from "./assistantBits";
import { ArrowUpRight, Circle, CircleDot } from "lucide-react";
import type { ExternalTask } from "../../../lib/externalApi";

export function currentTaskAssistant(task: ExternalTask, assignments: AssistantChatWork[]): string | undefined {
  const owner = assistantOwner(task);
  if (owner?.source === "claim") return owner.id;
  const assigned = new Set(assignments.filter(item=>item.taskId===task.taskId &&
    ["open","working","returned"].includes(item.status)).map(item=>item.assignee));
  return assigned.size===1 ? [...assigned][0] : assigned.size===0&&owner?.source==="assignment"?owner.id:undefined;
}

export function assignedOpenTasks(tasks: ExternalTask[], id: string, assignments: AssistantChatWork[] = []) {
  return tasks.filter(task => currentTaskAssistant(task, assignments) === id && task.state !== "done" && resolveBoardColumn(task) !== "done");
}

const stateLabel: Record<ExternalTask["state"], string> = {draft:"Draft",awaiting_external_start:"Waiting to start",active:"Active",idle:"Idle",jsonl_missing:"Session unavailable",launch_failed:"Start failed",done:"Done"};

export function isActiveBoardTask(task: ExternalTask) {
  return task.state === "active";
}

export function AssistantCurrentTasks({ id, featuredTaskId }: { id: string; featuredTaskId?: string }) {
  const tasks = useExternalTasks();
  const work = useQuery({queryKey:[...assistantChatKey,"board"],queryFn:listAssistantWork,retry:false,refetchInterval:30_000});
  const mine = assignedOpenTasks(tasks.isError ? [] : tasks.data ?? [], id, work.isError ? [] : work.data?.work ?? []).filter(task=>task.taskId!==featuredTaskId);
  const assignments = (work.isError ? [] : work.data?.work ?? []).filter(item=>item.assignee === id &&
    (!item.taskId || !tasks.data?.some(task=>task.taskId===item.taskId)) &&
    ["open","working","returned","revoked"].includes(item.status));
  const active = mine.filter(isActiveBoardTask);
  const assigned = mine.filter(task => task.state === "draft" || task.state === "awaiting_external_start");
  const idle = mine.filter(task => task.state === "idle");
  const blocked = mine.filter(task => task.state === "launch_failed" || task.state === "jsonl_missing");
  const rows = [
    {title:"In progress",tasks:active,work:assignments.filter(item=>item.status==="working"||item.status==="returned")},
    {title:"Assigned",tasks:assigned,work:assignments.filter(item=>item.status==="open")},
    {title:"Idle",tasks:idle,work:[]},
    {title:"Blocked",tasks:blocked,work:assignments.filter(item=>item.status==="revoked")}
  ];
  return <Sheet title="Current tasks" testId="assistant-current-tasks" bare studio caption={<Link to="/" className="assistant-summary-link">View board <ArrowUpRight size={14} aria-hidden="true"/></Link>}>
    {tasks.isLoading && <SheetNote testId="assistant-tasks-loading">Loading tasks…</SheetNote>}
    {tasks.isError && <div role="alert" className="org-row">Could not load current tasks. <button type="button" className="btn-secondary" onClick={() => void tasks.refetch()}>Try again</button></div>}
    {!tasks.isLoading && !tasks.isError && !work.isPending && !work.isError && mine.length === 0 && assignments.length === 0 && <SheetNote testId="assistant-tasks-empty">{featuredTaskId ? "No other current Board tasks." : "No current Board tasks."}</SheetNote>}
    {work.isError && <div className="org-row" role="status">Assistant assignments could not be loaded. <button type="button" className="btn-secondary" onClick={()=>void work.refetch()}>Try again</button></div>}
    {rows.map(group => group.tasks.length + group.work.length > 0 && <div key={group.title} data-task-group={group.title}>
      <h3 className="assistant-task-group">{group.title} · {group.tasks.length+group.work.length}</h3>
      {group.tasks.slice(0, 5).map(task => <Link key={task.taskId} className="assistant-summary-row assistant-task-row" to={`/tasks/${encodeURIComponent(task.taskId)}`}><ProfileRowContent icon={group.title === "In progress" ? CircleDot : Circle} title={task.title} end={group.title === "In progress" ? "In progress" : task.state === "draft" ? "Assigned" : stateLabel[task.state]} /></Link>)}
      {group.work.slice(0,Math.max(0,5-group.tasks.length)).map(item=><Link key={item.id} className="assistant-summary-row assistant-task-row" to={`/chat/${encodeURIComponent(item.conversationId)}`}><ProfileRowContent icon={group.title === "In progress" ? CircleDot : Circle} title={item.brief} end={assignmentStatus(item)} /></Link>)}
      {group.tasks.length+group.work.length > 5 && <SheetNote testId="assistant-tasks-more">{group.tasks.length+group.work.length-5} more on the Board</SheetNote>}
    </div>)}
  </Sheet>;
}
