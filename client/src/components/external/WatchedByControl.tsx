/*
 * WatchedByControl — "Watched by" on a task (assistant-sessions WU 12, AS-6; brief 4a). The operator puts one
 * Leadwright assistant on a session (`leadwright watch set`) or takes it off (`watch clear`); the assistant then
 * answers that session's questions: itself when it is in stage Acts, as a proposal in the Inbox when it is in Proposes.
 *
 * Presence gating (WU B1): no leadwright.json (404 `leadwright_absent`), a host outside the allowlist, a request that
 * never reached the server, and a Leadwright without any assistant show NOTHING, so a user without Leadwright sees
 * nothing new. A server refusal of any other kind is said in one line (broken is not absent).
 *
 * Both calls go through the server, which passes the operator secret to the CLI on stdin; the secret never reaches
 * this page. Nothing here writes into the session: the control only records who watches it.
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { decisionErrorText, outcomeUnknown } from "../assistant-items/assistantItemModel";
import { ApiError } from "../../lib/externalApi";
import { itemKeys } from "../../lib/itemsApi";
import { changeTaskWatch, fetchTaskWatch, watchKeys, type WatchCandidateView } from "../../lib/watchApi";
import { AssistantPill } from "./TaskCardAssistantPill";

const QUIET = new Set(["leadwright_absent", "host_not_allowed"]);

/** What a stage means for a watcher, in the words the operator needs (the answer route sends only for Acts). */
export function stageHint(stage: WatchCandidateView["stage"] | null): string {
  switch (stage) {
    case "acts":
      return "It answers this session's questions itself, within its limits; every answer is listed in Mission.";
    case "proposes":
      return "Its answers wait in the Inbox. Approving one sends it only if the watcher is in stage Acts when it next runs: only a watcher in stage Acts sends into a session, so otherwise you answer in the terminal.";
    case "watches":
      return "It only watches; it never answers.";
    default:
      return "";
  }
}

/** Plain words for a refused or lost change; the codes the item decisions share keep their text. */
export function watchErrorText(err: unknown): string {
  if (outcomeUnknown(err)) return "Leadwright may have done it anyway. This control shows what it holds now.";
  if (err instanceof ApiError) {
    const said = typeof err.payload.message === "string" && err.payload.message !== "" ? err.payload.message : null;
    switch (err.code) {
      case "not_found":
        return said ?? "Leadwright does not know this task or assistant, or no assistant watched it.";
      case "validation":
      case "denied":
        return said ?? `Leadwright refused (${err.code}).`;
      case "invalid_watch_request":
        return "That assistant cannot be chosen.";
      case "sec_fetch_site_missing":
        return "Setting a watcher needs a browser that sends its origin details: open the Command Center on this machine (or over https) and try again.";
      case "decision_in_progress":
        return "Another change of this session's watcher is still running (another tab or device). Wait a moment.";
    }
  }
  return decisionErrorText(err);
}

const optionText = (c: WatchCandidateView): string => `${c.name} (${c.stage}${c.status === "inactive" ? ", inactive" : ""})`;

export function WatchedByControl({ taskId }: { taskId: string }) {
  const qc = useQueryClient();
  const labelId = useId();
  const [choice, setChoice] = useState("");
  const query = useQuery({ queryKey: watchKeys.task(taskId), queryFn: () => fetchTaskWatch(taskId), retry: false, refetchOnWindowFocus: false, staleTime: 30_000 });
  const change = useMutation({
    mutationFn: (assistant: string | null) => changeTaskWatch(taskId, assistant),
    onSuccess: () => setChoice(""),
    // Also after a failure: a lost reply may have changed it anyway.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: watchKeys.task(taskId) });
      void qc.invalidateQueries({ queryKey: itemKeys.list }); // an open item's wording depends on who watches
    },
  });

  if (query.isPending) return null;
  if (query.isError) {
    if (!(query.error instanceof ApiError) || QUIET.has(query.error.code)) return null;
    return (
      <p className="m-0 px-3 pb-2 text-[12px] text-[var(--muted)] md:px-[22px]" data-testid="task-watch-error">
        Who watches this session could not be read.
      </p>
    );
  }
  const view = query.data;
  if (!Array.isArray(view.candidates)) return null; // not a watch view (an older server): show nothing
  if (view.assistantId === null && view.candidates.length === 0) return null; // nothing to choose from
  const chosen = view.candidates.find((c) => c.id === choice) ?? null;
  const hint = stageHint(view.assistantId === null ? (chosen?.stage ?? null) : view.stage);

  return (
    <div className="w-full px-3 pb-2 md:px-[22px]" data-testid="task-watch">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span id={labelId} className="font-semibold">
          Watched by
        </span>
        {view.assistantId !== null ? (
          <>
            <AssistantPill name={view.assistantName ?? view.assistantId} label={`Watched by assistant ${view.assistantName ?? view.assistantId}`} testId="task-watch-assistant" suffix={view.stage} />
            <button type="button" className="ax-btn2" disabled={change.isPending} onClick={() => change.mutate(null)} data-testid="task-watch-clear">
              {change.isPending ? "Stopping…" : "Stop watching"}
            </button>
          </>
        ) : (
          <>
            <select
              aria-labelledby={labelId}
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              disabled={change.isPending}
              className="h-8 max-w-full rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[12px] pointer-coarse:min-h-[44px]"
              data-testid="task-watch-select"
            >
              <option value="">No one</option>
              {view.candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {optionText(c)}
                </option>
              ))}
            </select>
            <button type="button" className="ax-btn2" disabled={change.isPending || choice === ""} onClick={() => change.mutate(choice)} data-testid="task-watch-set">
              {change.isPending ? "Setting…" : "Watch this session"}
            </button>
          </>
        )}
      </div>
      {hint !== "" && (
        <p className="m-0 mt-1 text-[12px] text-[var(--muted)]" data-testid="task-watch-hint">
          {hint}
        </p>
      )}
      {change.isError && (
        <p role="alert" className="m-0 mt-1 text-[12px] text-[var(--err)]" data-testid="task-watch-change-error">
          {watchErrorText(change.error)}
        </p>
      )}
    </div>
  );
}
