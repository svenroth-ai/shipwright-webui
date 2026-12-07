/*
 * WatchedByControl — "Watched by" on a task (assistant-sessions WU 12, AS-6; brief 4a). The operator puts one
 * Leadwright assistant on a session (`leadwright watch set`) or takes it off (`watch clear`); the assistant then
 * answers that session's questions: itself when it is in stage Acts, as a proposal in the Inbox when it is in Proposes.
 *
 * A chip ("Watched by nobody" / "Watched by <name>") that opens the choices. It sits in the Mission tab row, on a
 * phone in the Info view (`placement`). The change's state lives in the shared mutation cache, so a running change
 * or its error survives the move between those two places.
 *
 * Presence gating (WU B1): no leadwright.json (404 `leadwright_absent`), a host outside the allowlist, a request that
 * never reached the server, and a Leadwright without any assistant show NOTHING, so a user without Leadwright sees
 * nothing new. A server refusal of any other kind is said in one line (broken is not absent).
 *
 * Both calls go through the server, which passes the operator secret to the CLI on stdin; the secret never reaches
 * this page. Nothing here writes into the session: the control only records who watches it.
 */
import { useId, useRef, useState } from "react";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Eye, X } from "lucide-react";

import { decisionErrorText, outcomeUnknown } from "../assistant-items/assistantItemModel";
import { ApiError } from "../../lib/externalApi";
import { itemKeys } from "../../lib/itemsApi";
import { changeTaskWatch, fetchTaskWatch, watchKeys, type WatchCandidateView } from "../../lib/watchApi";
import { Sheet } from "../common/Sheet";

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

type Stage = WatchCandidateView["stage"];
const STAGES: { stage: Stage; label: string }[] = [
  { stage: "watches", label: "Watches" },
  { stage: "proposes", label: "Proposes" },
  { stage: "acts", label: "Acts" },
];

/** The light surface the Shiplog link next to it uses; `compact-tab-surface` keeps dark text on the photo. */
const SURFACE = "compact-tab-surface rounded-lg border border-[var(--line)] bg-white shadow-sm";

interface Option {
  id: string | null;
  label: string;
  stage: Stage | null;
}

export function WatchedByControl({ taskId, placement }: { taskId: string; placement: "row" | "panel" }) {
  const qc = useQueryClient();
  const hintId = useId();
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const mutationKey = ["org", "task-watch-change", taskId];
  const query = useQuery({ queryKey: watchKeys.task(taskId), queryFn: () => fetchTaskWatch(taskId), retry: false, refetchOnWindowFocus: false, staleTime: 30_000 });
  const change = useMutation({
    mutationKey,
    // Long enough to survive a move between tab row and Info view, short enough not to greet a later visit.
    // Accepted: an error of a moved (or nowhere mounted) control expires after this time.
    gcTime: 30_000,
    mutationFn: (assistant: string | null) => changeTaskWatch(taskId, assistant),
    // Also after a failure: a lost reply may have changed it anyway. Returned, so "pending" lasts until re-read.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: watchKeys.task(taskId) }),
        qc.invalidateQueries({ queryKey: itemKeys.list }), // an open item's wording depends on who watches
      ]),
  });
  const runs = useMutationState({ filters: { mutationKey }, select: (m) => m.state });
  const last = runs[runs.length - 1];
  const pending = last?.status === "pending";
  const clearRuns = () => {
    const cache = qc.getMutationCache();
    for (const m of cache.findAll({ mutationKey })) cache.remove(m);
    change.reset();
  };
  const dismiss = () => {
    clearRuns();
    chipRef.current?.focus();
  };

  if (query.isPending) return null;
  // Only a failed FIRST read replaces the control: a failed re-read must not hide the error of a change.
  if (query.isError && !query.data) {
    if (!(query.error instanceof ApiError) || QUIET.has(query.error.code)) return null;
    return (
      <p className={`${SURFACE} m-0 min-w-0 max-w-[260px] px-2.5 py-1 text-[12px] leading-tight text-[var(--body)]`} data-testid="task-watch-error">
        Who watches this session could not be read.
      </p>
    );
  }
  const view = query.data;
  if (!Array.isArray(view.candidates)) return null; // not a watch view (an older server): show nothing
  if (view.assistantId === null && view.candidates.length === 0) return null; // nothing to choose from

  const watcher = view.assistantId === null ? null : (view.assistantName ?? view.assistantId);
  const options: Option[] = [
    { id: null, label: "Nobody", stage: null },
    ...view.candidates.map((c) => ({ id: c.id, label: optionText(c), stage: c.stage })),
  ];
  // A watcher that is no longer offered (archived) is still the current choice.
  if (view.assistantId !== null && !view.candidates.some((c) => c.id === view.assistantId)) {
    options.push({ id: view.assistantId, label: view.stage ? `${watcher} (${view.stage})` : String(watcher), stage: view.stage });
  }
  const shownStages = STAGES.filter((s) => options.some((o) => o.stage === s.stage));
  const busy = last?.variables === null ? "Stopping…" : "Setting…";
  const text = pending ? busy : `Watched by ${watcher ?? "nobody"}`;

  const choose = (id: string | null) => {
    setOpen(false);
    if (id === view.assistantId || pending) return;
    clearRuns();
    change.mutate(id);
  };

  return (
    <div className={`relative flex min-w-0 ${placement === "panel" ? "flex-col items-start gap-1.5" : "items-center"}`} data-testid="task-watch">
      <button
        ref={chipRef}
        type="button"
        className={`${SURFACE} inline-flex min-h-11 min-w-0 max-w-full items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold text-[var(--body)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent,#0E7A6B)] md:text-[13px] lg:min-h-9 pointer-coarse:min-h-11`}
        // aria-disabled, not disabled: focus returns here when the menu closes and must not be lost.
        aria-disabled={pending || undefined}
        aria-busy={pending || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={pending ? busy : `Watched by: ${watcher ?? "nobody"}`}
        title={text}
        data-testid="task-watch-chip"
        onClick={() => {
          if (!pending) setOpen(true);
        }}
      >
        <Eye size={14} aria-hidden="true" className="shrink-0" />
        <span className="truncate">{text}</span>
        <ChevronDown size={13} aria-hidden="true" className="shrink-0" />
      </button>

      {last?.status === "error" && (
        <div
          role="alert"
          className={`${SURFACE} flex items-start gap-1 py-1 pl-2.5 pr-1 text-[12px] ${placement === "row" ? "absolute right-0 top-full z-40 mt-1 w-[min(300px,80vw)]" : "w-full"}`}
          data-testid="task-watch-change-error"
        >
          <span className="min-w-0 flex-1 py-1.5 text-[var(--color-error,#B91C1C)]">{watchErrorText(last.error)}</span>
          <button type="button" aria-label="Dismiss" onClick={dismiss} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--body)] pointer-coarse:h-11 pointer-coarse:w-11">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Watched by"
        anchorRef={chipRef}
        testId="task-watch-sheet"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          currentRef.current?.focus();
        }}
      >
        <div className="sw-actions" data-testid="task-watch-menu">
          {options.map((o) => {
            const current = o.id === view.assistantId;
            return (
              <button
                key={o.id ?? ""}
                ref={current ? currentRef : undefined}
                type="button"
                className="sw-action"
                aria-current={current ? "true" : undefined}
                aria-describedby={o.stage ? `${hintId}-${o.stage}` : undefined}
                data-testid={o.id === null ? "task-watch-none" : `task-watch-option-${o.id}`}
                onClick={() => choose(o.id)}
              >
                <Check size={16} aria-hidden="true" className={current ? "shrink-0" : "invisible shrink-0"} />
                <span className="min-w-0 break-words">{o.label}</span>
              </button>
            );
          })}
        </div>
        {shownStages.length > 0 && (
          <dl className="m-0 border-t border-[var(--color-border)] px-5 pb-4 pt-3 text-[12px] leading-snug text-[var(--body,#44403C)]">
            {shownStages.map((s) => (
              <div key={s.stage} className="mb-2 last:mb-0">
                <dt className="font-semibold text-[var(--color-text)]">{s.label}</dt>
                <dd className="m-0" id={`${hintId}-${s.stage}`} data-testid={`task-watch-hint-${s.stage}`}>
                  {stageHint(s.stage)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Sheet>
    </div>
  );
}
