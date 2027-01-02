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

export function AssistantWakeNow({ id, history = false }: { id: string; history?: boolean }) {
  // The server lists wake tasks only on request (`?kind=wake`); a key of its own so the board's cache is never read as wake data.
  const tasks = useQuery({ queryKey: ["assistant-wake-tasks"], queryFn: listWakeTasks, refetchInterval: 5_000, retry: false });
  if (history && tasks.isError) return <p role="alert">Current automatic work could not be checked. <button type="button" className="btn-outline" onClick={() => void tasks.refetch()}>Try again</button></p>;
  if (!tasks.data) return null;
  const open = openWakeTasksOf(tasks.data, id, Date.now());
  if (open.length === 0) return null;
  return (
    <div className="org-rows" data-testid="assistant-wake-now">
      {history && <h3>Current automatic work</h3>}
      {open.map(({ task, status }) => (
        <div key={task.taskId} className="org-row" data-testid={`assistant-wake-${task.taskId}`} data-status={status}>
          <span className={status === "stuck" ? "ax-state is-warn" : "ax-state is-idle"}>{status === "stuck" ? "stuck" : "wake"}</span>
          <span className="[overflow-wrap:anywhere]">{WORDS[status]}</span>
          {status === "running" && (
            <Link className="ax-btn2" to={`/tasks/${task.taskId}`} data-testid={`assistant-wake-terminal-${task.taskId}`}>
              open terminal
            </Link>
          )}
        </div>
      ))}
    </div>
  );
}
