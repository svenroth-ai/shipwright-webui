/*
 * AssistantWakeNow — the wake sessions of one assistant under "Doing now"
 * (wake-session WU 4, FR-01.78). A wake task is hidden from the board and every
 * list; this is the one place it shows: a running one with a link to its
 * terminal, one still starting, and a stuck one (no live terminal, not closed)
 * named as stuck. Done wake tasks never show. Read only.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { listWakeTasks, openWakeTasksOf, type WakeTaskStatus } from "../../../lib/wakeTasks";

const WORDS: Record<WakeTaskStatus, string> = {
  running: "is awake and working",
  starting: "is waking up",
  stuck: "woke but is stuck: no terminal runs and the wake was never closed",
  done: "finished",
};

export function AssistantWakeNow({ id }: { id: string }) {
  // The server lists wake tasks only on request (`?kind=wake`); a key of its own so the board's cache is never read as wake data.
  const tasks = useQuery({ queryKey: ["assistant-wake-tasks"], queryFn: listWakeTasks, refetchInterval: 5_000, retry: false });
  if (!tasks.data) return null;
  const open = openWakeTasksOf(tasks.data, id, Date.now());
  if (open.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 px-4 pb-3" data-testid="assistant-wake-now">
      {open.map(({ task, status }) => (
        <div key={task.taskId} className="flex items-center gap-2 text-[13px]" data-testid={`assistant-wake-${task.taskId}`} data-status={status}>
          <span className={status === "stuck" ? "inbox-dchip is-warn" : "inbox-dchip is-assistant"}>{status === "stuck" ? "stuck" : "wake"}</span>
          <span className="[overflow-wrap:anywhere]">{WORDS[status]}</span>
          {status === "running" && (
            <Link className="underline" to={`/tasks/${task.taskId}`} data-testid={`assistant-wake-terminal-${task.taskId}`}>
              open terminal
            </Link>
          )}
        </div>
      ))}
    </div>
  );
}
