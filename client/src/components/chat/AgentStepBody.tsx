/*
 * AgentStepBody - the detail of an agent step (FR-01.86): its task, kind, current activity, step count, recent
 * steps (read from the agent's own transcript while this is open) and what it returned, as formatted text.
 */
import { useEffect, useMemo, useRef } from "react";

import { useSubagentTranscript } from "../../hooks/useSubagentTranscript";
import { CHAT_STUB_RESULT } from "../../types/chatWire";
import { CodeCopyButton } from "../external/CodeCopyButton";
import { ChatText } from "./ChatText";
import { toolLine } from "./chatToolSummary";
import type { ToolItem } from "./stepKind";

const RECENT = 30;
const REFETCH_MS = 1000;

/** The last tool steps of an agent transcript (JSONL tail), oldest first; a line that does not parse is skipped. */
export function recentSteps(content: string): string[] {
  const out: string[] = [];
  for (const line of content.split("\n")) {
    if (line.trim() === "") continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    const entry = value as { type?: unknown; message?: { content?: unknown } };
    if (entry?.type !== "assistant" || !Array.isArray(entry.message?.content)) continue;
    for (const block of entry.message.content as Array<{ type?: unknown; name?: unknown; input?: unknown }>) {
      if (block?.type !== "tool_use" || typeof block.name !== "string") continue;
      out.push(toolLine({ name: block.name, input: (block.input ?? {}) as Record<string, unknown>, status: "done" }));
    }
  }
  return out.slice(-RECENT);
}

/** Asks again when the step count or the status changes, at most once per second; without an answer it shows nothing. */
function RecentSteps({ taskId, agentId, changes }: { taskId: string; agentId: string; changes: string }) {
  const query = useSubagentTranscript(taskId, agentId, true, false);
  const refetch = useRef(query.refetch);
  refetch.current = query.refetch;
  const asked = useRef({ changes, at: Date.now() });
  useEffect(() => {
    if (asked.current.changes === changes) return undefined;
    const t = setTimeout(() => {
      asked.current = { changes, at: Date.now() };
      void refetch.current();
    }, Math.max(0, REFETCH_MS - (Date.now() - asked.current.at)));
    return () => clearTimeout(t);
  }, [changes]);
  const content = query.data?.status === "ok" ? query.data.content : "";
  const steps = useMemo(() => recentSteps(content), [content]);
  if (steps.length === 0) return null;
  return (
    <>
      <p className="chat-detail-label">Recent steps</p>
      <ul className="chat-detail-recent" data-testid="chat-agent-recent">{steps.map((s, i) => <li key={i}>{s}</li>)}</ul>
    </>
  );
}

export function AgentStepBody({ item, taskId }: { item: ToolItem; taskId: string | undefined }) {
  const task = item.task;
  const prompt = typeof item.input.prompt === "string" ? item.input.prompt : "";
  const kind = task?.subagentType ?? (typeof item.input.subagent_type === "string" ? item.input.subagent_type : "agent");
  const result = item.result === CHAT_STUB_RESULT ? undefined : item.result;
  const summary = task?.summary !== undefined && task.summary !== "" && task.summary !== CHAT_STUB_RESULT && task.summary !== result ? task.summary : undefined;
  const count = task?.toolUses;
  return (
    <>
      <p className="chat-detail-meta" data-testid="chat-agent-kind">
        {kind}
        {count !== undefined && count > 0 && <> &middot; {count} {count === 1 ? "step" : "steps"}</>}
        {task?.status === "running" && task.lastTool && <> &middot; now: {task.lastTool}</>}
      </p>
      {prompt !== "" && <><p className="chat-detail-label">Task</p><pre className="chat-step-result" data-testid="chat-agent-task">{prompt}</pre></>}
      {task && taskId && <RecentSteps taskId={taskId} agentId={task.taskId} changes={`${task.toolUses ?? 0}:${task.status}`} />}
      {(result !== undefined || summary !== undefined) && (
        <>
          <div className="chat-detail-row"><p className="chat-detail-label">Result</p><CodeCopyButton text={[result, summary].filter((t) => t !== undefined).join("\n\n")} /></div>
          <div className="chat-step-result chat-task-result" data-testid="chat-task-result" data-error={task?.status === "failed" || (!task && item.status === "error") ? "" : undefined}>
            {result !== undefined && <ChatText text={result} done />}
            {summary !== undefined && <ChatText text={summary} done />}
          </div>
        </>
      )}
    </>
  );
}
