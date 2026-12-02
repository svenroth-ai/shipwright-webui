/*
 * AssistantLearned — the assistant page's "What it learned" sheet with Fold
 * into the skill (assistant-sessions WU 14B placed it, WU 10 wires it; AS-16,
 * decision 10: nothing folds without the operator's click).
 *
 * The lines come from `leadwright learning list` (`fetchLearningList`): each
 * with its folded flag, plus `listHash`, the fold's If-Match. Fold sends that
 * hash, so Leadwright folds exactly the lines the operator saw; a list that
 * changed meanwhile is a 412, read again and shown, never folded unseen. While
 * the CLI runs the button says so and cannot be clicked twice. Afterwards the
 * learnings (`["org","lead-learnings",id]` and the list under it) and the
 * Inbox's fold reminders are read again.
 *
 * When Leadwright cannot list the lines (no checkout configured, CLI down),
 * the file itself is shown read-only as before and Fold stays off, with the
 * reason.
 */

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError } from "../../../lib/externalApi";
import { fetchLeadLearnings } from "../../../lib/orgApi";
import { cliErrorText } from "../../../lib/assistantApi";
import { fetchLearningList, foldLearnings, learningKeys, type LearningLineView, type LearningListView } from "../../../lib/learningsApi";
import { DocumentMarkdown } from "../../external/SmartViewer/DocumentMarkdown";
import { Sheet, SheetNote } from "./assistantBits";

/** Plain words for a refused fold; the CLI's own text stays on the server. */
export function foldErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "conflict") return "The list changed since you saw it, so nothing was folded. Fold again once the list below is current.";
    if (err.code === "operator_route_refused") return "The Command Center refused to fold from this address: open it from one of its trusted addresses.";
    if (err.code === "operator_secret_unavailable") return "Leadwright's operator secret is not available to the Command Center.";
    if (err.code === "busy") return "Leadwright is busy with the learnings file. Try again in a moment.";
  }
  return `Couldn't fold: ${cliErrorText(err)}`;
}

function LearnedLine({ line }: { line: LearningLineView }) {
  const text = line.text.replace(/^- /, "");
  return (
    <li className={line.folded ? "text-[var(--muted)]" : undefined} data-testid={`assistant-learned-line-${line.line}`} data-folded={line.folded ? "true" : "false"}>
      <span>{text}</span>
      {line.folded && (
        <span className="ml-2 rounded border border-[var(--line)] px-1 text-[11px]" data-testid={`assistant-learned-folded-${line.line}`}>
          folded
        </span>
      )}
    </li>
  );
}

/** The file itself, read-only, when Leadwright cannot list the lines. */
function RawLearnings({ id, reason }: { id: string; reason: string }) {
  const raw = useQuery({ queryKey: learningKeys.all(id), queryFn: () => fetchLeadLearnings(id), retry: false });
  const missing = raw.error instanceof ApiError && raw.error.status === 404;
  return (
    <>
      <SheetNote testId="assistant-learned-list-error">Leadwright could not list what it learned ({reason}), so Fold is off.</SheetNote>
      {raw.isPending ? null : missing || (raw.data !== undefined && raw.data.trim() === "") ? (
        <SheetNote testId="assistant-learned-empty">Nothing learned yet.</SheetNote>
      ) : raw.data !== undefined ? (
        <div className="max-h-[320px] overflow-y-auto px-4 pb-3 text-[13px]" data-testid="assistant-learned-text">
          <DocumentMarkdown text={raw.data} />
        </div>
      ) : (
        <SheetNote testId="assistant-learned-error">The learnings file could not be read either ({cliErrorText(raw.error)}).</SheetNote>
      )}
    </>
  );
}

export function AssistantLearned({ id }: { id: string }) {
  const qc = useQueryClient();
  // Each list spawns the CLI: no retry, and a window focus within half a minute reuses the list on screen.
  const list = useQuery({ queryKey: learningKeys.list(id), queryFn: () => fetchLearningList(id), retry: false, staleTime: 30_000 });
  const [done, setDone] = useState<string | null>(null);
  const fold = useMutation({
    // `count` is what the operator saw when clicking, not whatever the cache holds when the reply arrives.
    mutationFn: ({ listHash }: { listHash: string; count: number }) => foldLearnings(id, listHash),
    onMutate: () => setDone(null),
    onSuccess: (reply: LearningListView, { count: before }) => {
      qc.setQueryData(learningKeys.list(id), reply);
      setDone(`Folded ${before === 1 ? "1 line" : `${before} lines`}. They stay in the list and no longer count toward the reminder.`);
    },
    onSettled: () => {
      // Also after a failure: a 412 carries a newer list, and a lost reply may have folded anyway.
      void qc.invalidateQueries({ queryKey: learningKeys.all(id) });
      void qc.invalidateQueries({ queryKey: learningKeys.reminders });
    },
  });

  // A failed re-read keeps React Query's old list: never show it as current, never fold its (possibly stale) hash.
  const data = list.isError ? undefined : list.data;
  // Off while a fold runs AND while the list is being read again: the hash on screen may be stale until it arrives.
  const canFold = data !== undefined && data.unfolded > 0 && !fold.isPending && !list.isFetching;
  const caption = data === undefined ? undefined : data.unfolded === 0 ? "all folded" : `${data.unfolded} not folded yet`;

  return (
    <Sheet title="What it learned" caption={caption} testId="assistant-learned">
      {list.isPending ? (
        <SheetNote testId="assistant-learned-loading">Loading…</SheetNote>
      ) : data === undefined ? (
        <RawLearnings id={id} reason={cliErrorText(list.error)} />
      ) : data.lines.length === 0 ? (
        <SheetNote testId="assistant-learned-empty">Nothing learned yet.</SheetNote>
      ) : (
        <ul className="m-0 max-h-[320px] list-none space-y-1.5 overflow-y-auto px-4 py-3 text-[13px]" data-testid="assistant-learned-list">
          {data.lines.map((line) => (
            <LearnedLine key={line.line} line={line} />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-2.5 text-[12px] text-[var(--muted)]">
        <button
          type="button"
          className="btn-primary pointer-coarse:min-h-[44px]"
          disabled={!canFold}
          aria-busy={fold.isPending || undefined}
          onClick={() => data !== undefined && fold.mutate({ listHash: data.listHash, count: data.unfolded })}
          data-testid="assistant-fold"
        >
          {fold.isPending ? "Folding…" : "Fold into the skill"}
        </button>
        <span>A skill change: the skill check reviews it, you confirm.</span>
      </div>
      {(fold.isError || done !== null) && (
        <p
          className="m-0 border-t border-[var(--line)] px-4 py-2 text-[12px]"
          role={fold.isError ? "alert" : "status"}
          data-testid={fold.isError ? "assistant-fold-error" : "assistant-fold-done"}
        >
          {fold.isError ? foldErrorText(fold.error) : done}
        </p>
      )}
    </Sheet>
  );
}
