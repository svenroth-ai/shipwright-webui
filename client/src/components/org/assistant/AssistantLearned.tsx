/*
 * AssistantLearned — the assistant page's "What it learned" sheet with a review marker (assistant-sessions WU 14B placed it, WU 10 wires it; AS-16,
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
 *
 * WU 14C (AS-11): every line has Edit and Remove (`AssistantLearnedLine`), sent
 * through `leadwright learning edit|remove --line <n> --if-match <hash>` with
 * the hash the list showed. A line that changed since is a 412 that carries
 * the lines as they are now: they replace the list on screen, nothing is
 * applied unseen. After a success the reply IS the new list (one spawn, not
 * two); only a failure reads the list again. One change runs at a time: Fold,
 * Edit and Remove are all off while any of them runs or the list is read again.
 */

import { useEffect, useRef, useState } from "react";
import { Archive, ChevronRight } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError } from "../../../lib/externalApi";
import { fetchLeadLearnings } from "../../../lib/orgApi";
import { cliErrorText } from "../../../lib/assistantApi";
import {
  conflictCurrent,
  editLearningLine,
  fetchLearningList,
  foldLearnings,
  learningKeys,
  removeLearningLine,
  type LearningLineView,
  type LearningListView,
} from "../../../lib/learningsApi";
import { DocumentMarkdown } from "../../external/SmartViewer/DocumentMarkdown";
import { SkillEvolutionButton } from "./SkillEvolution";
import { LearningImprovement } from "./SkillImprovement";
import { LearningSkillButton } from "./LearningSkill";
import { reconcileLearnings, type ContextLearningApproval } from "../../../lib/learningsApi";
import { listAssistantChats, assistantChatKey } from "../../../lib/assistantChatApi";
import { AssistantLearnedLine, LearningSource, learningLineWords } from "./AssistantLearnedLine";
import { Sheet, SheetNote } from "./assistantBits";

/** Plain words for a refused review marker, edit or removal; the CLI's own text stays on the server. */
export function foldErrorText(err: unknown, verb: "fold" | "save" | "remove" = "fold"): string {
  const action = verb === "fold" ? "mark as reviewed" : verb;
  if (err instanceof ApiError) {
    // A failed write that may have landed must not read as "nothing happened" (the list below is re-read either way).
    if (err.payload.applied === true) {
      if (verb === "fold") return "Leadwright marked the lines as reviewed but could not record the audit. The list below is current.";
      return `Leadwright ${verb === "save" ? "saved" : "removed"} it but could not record it. The list below is current.`;
    }
    if (err.payload.outcomeUnknown === true) return `It is not known whether that was ${verb === "fold" ? "marked as reviewed" : verb === "save" ? "saved" : "removed"}. The list below is current.`;
    if (err.code === "conflict") {
      return verb === "fold"
        ? "The list changed before the review could be recorded. Review the current list and try again."
        : `That line changed since you saw it, so nothing was ${verb === "save" ? "saved" : "removed"}. The list below is current.`;
    }
    if (err.code === "validation") return "Leadwright did not accept those words. Shorten the learning or remove special formatting, then try again.";
    if (err.code === "operator_route_refused") return `The Command Center refused to ${action} from this address: open it from one of its trusted addresses.`;
    if (err.code === "operator_secret_unavailable") return "Leadwright's operator secret is not available to the Command Center.";
    if (err.code === "busy") return "Leadwright is busy with the learnings file. Try again in a moment.";
  }
  return `Couldn't ${action}: ${cliErrorText(err)}`;
}

/** The file itself, read-only, when Leadwright cannot list the lines. */
function RawLearnings({ id, reason }: { id: string; reason: string }) {
  const raw = useQuery({ queryKey: learningKeys.all(id), queryFn: () => fetchLeadLearnings(id), retry: false });
  const missing = raw.error instanceof ApiError && raw.error.status === 404;
  return (
    <>
      <SheetNote testId="assistant-learned-list-error">Leadwright could not list what it learned ({reason}), so review marking is unavailable.</SheetNote>
      {raw.isPending ? null : missing || (raw.data !== undefined && raw.data.trim() === "") ? (
        <SheetNote testId="assistant-learned-empty">Nothing learned yet.</SheetNote>
      ) : raw.data !== undefined ? (
        <div className="max-h-[320px] overflow-y-auto px-4 py-3" data-testid="assistant-learned-text">
          <DocumentMarkdown text={raw.data} />
        </div>
      ) : (
        <SheetNote testId="assistant-learned-error">The learnings file could not be read either ({cliErrorText(raw.error)}).</SheetNote>
      )}
    </>
  );
}

export function AssistantLearned({ id, skill, bundledObserver = false, showArchive = true }: { id: string; skill?: string; bundledObserver?: boolean; showArchive?: boolean }) {
  const qc = useQueryClient();
  // Each list spawns the CLI: no retry, and a window focus within half a minute reuses the list on screen.
  const list = useQuery({ queryKey: learningKeys.list(id), queryFn: () => fetchLearningList(id), retry: false, staleTime: 30_000 });
  const [done, setDone] = useState<string | null>(null);
  const [lineDone, setLineDone] = useState<string | null>(null);
  const recoveredFor = useRef<string | null>(null);
  const recovery = useMutation({
    mutationFn: (approval?: ContextLearningApproval) => approval ? reconcileLearnings(id, approval) : reconcileLearnings(id),
    retry: false,
    onSuccess: async (reply) => {
      if (reply.promoted > 0) {
        await Promise.all([qc.invalidateQueries({ queryKey: learningKeys.all(id) }), qc.invalidateQueries({ queryKey: learningKeys.reminders }), qc.invalidateQueries({ queryKey: ["org", "shared-doc", "sharedprofile.md"] }), qc.invalidateQueries({ queryKey: ["org", "principal"] }), qc.invalidateQueries({ queryKey: assistantChatKey })]);
      }
    },
  });
  const recover = recovery.mutate;
  const contextReviews = recovery.data?.contextReviews ?? [];
  const contexts = useQuery({ queryKey: [...assistantChatKey, "list", "", false], queryFn: () => listAssistantChats("", false), enabled: contextReviews.length > 0, retry: false });
  useEffect(() => {
    if (!list.isSuccess || recoveredFor.current === id) return;
    recoveredFor.current = id;
    recover(undefined);
  }, [id, list.isSuccess, recover]);
  // Successful saves per line number: closes that line's editor (also when Leadwright kept the same hash).
  const [saves, setSaves] = useState<Record<number, number>>({});

  /** After a success the reply is the new list; the file's own read and the Inbox's reminders are the only other readers. */
  const settleOk = (reply: LearningListView) => {
    qc.setQueryData(learningKeys.list(id), reply);
    void qc.invalidateQueries({ queryKey: learningKeys.all(id), exact: true });
    void qc.invalidateQueries({ queryKey: learningKeys.reminders });
  };
  /** After a failure: a 412 carries the current lines (shown at once), anything else (a lost reply may have applied) reads again. */
  const settleError = (err: unknown) => {
    const current = conflictCurrent(err);
    if (current !== null) {
      qc.setQueryData<LearningListView>(learningKeys.list(id), (old) => ({ ...current, remind: old?.remind ?? false }));
    } else {
      void qc.invalidateQueries({ queryKey: learningKeys.all(id) });
    }
    void qc.invalidateQueries({ queryKey: learningKeys.reminders });
  };

  const fold = useMutation({
    // `count` is what the operator saw when clicking, not whatever the cache holds when the reply arrives.
    mutationFn: ({ listHash }: { listHash: string; count: number }) => foldLearnings(id, listHash),
    onMutate: async () => {
      // A refetch that started before the click must not land after the reply and bring back old hashes.
      await qc.cancelQueries({ queryKey: learningKeys.list(id) });
      change.reset();
      setDone(null);
      setLineDone(null);
    },
    onSuccess: (reply: LearningListView, { count: before }) => {
      settleOk(reply);
      setDone(`Marked ${before === 1 ? "1 line" : `${before} lines`} as reviewed. The lines remain in the list.`);
    },
    onError: settleError,
  });

  type LineChange = { verb: "save" | "remove"; line: LearningLineView; text?: string };
  const change = useMutation({
    mutationFn: ({ verb, line, text }: LineChange) =>
      verb === "save" ? editLearningLine(id, { line: line.line, hash: line.hash, text: text ?? "" }) : removeLearningLine(id, { line: line.line, hash: line.hash }),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: learningKeys.list(id) });
      fold.reset();
      setDone(null);
      setLineDone(null);
    },
    onSuccess: (reply: LearningListView, { verb, line }) => {
      settleOk(reply);
      setLineDone(verb === "save" ? `Saved line ${line.line}.` : `Removed line ${line.line}.`);
      if (verb === "save") setSaves((s) => ({ ...s, [line.line]: (s[line.line] ?? 0) + 1 }));
    },
    onError: settleError,
  });

  // A failed re-read keeps React Query's old list: never show it as current, never fold or change its (possibly stale) hashes.
  const data = list.isError ? undefined : list.data;
  // Off while a change runs AND while the list is being read again: the hashes on screen may be stale until it arrives.
  const idle = !fold.isPending && !change.isPending && !list.isFetching && !recovery.isPending;
  const canFold = data !== undefined && data.unfolded > 0 && idle;
  const caption = data === undefined ? undefined : data.unfolded === 0 ? "all reviewed" : `${data.unfolded} awaiting review`;
  const changing = change.isPending ? change.variables?.line.line : undefined;
  const activeLines = data?.lines.filter(line => !line.archivedBy) ?? [];
  const archivedLines = data?.lines.filter(line => line.archivedBy) ?? [];

  return (
    <Sheet title="Confirmed learnings" caption={caption} testId="assistant-learned">
      {list.isPending ? (
        <SheetNote testId="assistant-learned-loading">Loading…</SheetNote>
      ) : data === undefined ? (
        <RawLearnings id={id} reason={cliErrorText(list.error)} />
      ) : data.lines.length === 0 ? (
        <><SheetNote testId="assistant-learned-empty">Nothing learned yet.</SheetNote>
            {skill && !bundledObserver && <LearningSkillButton bundledObserver={bundledObserver} skill={skill} id={id} lines={[]} disabled={!idle} onActivated={() => setDone("Skill updated.")} />}</>
      ) : (
        <>
          {bundledObserver ? <LearningSkillButton bundledObserver skill={skill} id={id} lines={activeLines} disabled={!idle} onActivated={() => setDone("New skill in use for the next session.")} /> : <details className="assistant-learning-tools"><summary>Skill improvements <ChevronRight size={16} aria-hidden="true"/></summary>
            <LearningSkillButton skill={skill} id={id} lines={activeLines} disabled={!idle} onActivated={() => setDone("New skill in use for the next session.")} />
            {skill && data.lines.some((line) => line.valid && !line.folded) && <p className="org-row org-meta">Claude assesses learnings within this assistant’s budget. Marking a learning reviewed does not approve code.</p>}
          </details>}
          {!!activeLines.length && <ul className={"org-rows m-0 list-none overflow-y-auto p-0 " + (skill ? "max-h-[min(32rem,65dvh)]" : "max-h-[320px]")}
            data-testid="assistant-learned-list">
            {activeLines.map((line) => (
              <AssistantLearnedLine
                key={`${line.line}-${line.hash}`}
                line={line}
                improvement={skill && line.valid && !line.folded ? <details key={skill} className="assistant-learning-tools w-full min-w-0 basis-full">
                  <summary>Improve using this learning <ChevronRight size={16} aria-hidden="true"/></summary><div><SkillEvolutionButton id={id} skill={skill} words={learningLineWords(line.text)} learning={{ line: line.line, hash: line.hash }} /></div>
                  <LearningImprovement id={id} line={line.line} hash={line.hash} expectedSkill={skill} />
                </details> : undefined}
                disabled={!idle}
                pending={changing === line.line}
                error={change.isError && change.variables.verb === "save" && change.variables.line.line === line.line && change.variables.line.hash === line.hash
                  ? { text: change.variables.text, message: foldErrorText(change.error, "save") } : undefined}
                savedNonce={saves[line.line] ?? 0}
                onEdit={(l, text) => change.mutate({ verb: "save", line: l, text })}
                onRemove={(l) => change.mutate({ verb: "remove", line: l })}
              />
            ))}
          </ul>}
          {!activeLines.length && <SheetNote testId="assistant-learned-current-empty">No current learnings awaiting use.</SheetNote>}
        </>
      )}
      {(fold.isPending || (data?.unfolded ?? 0) > 0) && <div className="org-row org-meta assistant-learning-actions">
        <button
          type="button"
          className={bundledObserver ? "btn-outline btn-row-level" : "btn-primary"}
          disabled={!canFold}
          aria-busy={fold.isPending || undefined}
          onClick={() => data !== undefined && fold.mutate({ listHash: data.listHash, count: data.unfolded })}
          data-testid="assistant-fold"
        >
          {fold.isPending ? "Marking as reviewed…" : "Mark as reviewed"}
        </button>
        <span>{skill ? "Records your review without changing the skill or approving code." : "Records your review. You can create a skill from confirmed learnings later."}</span>
      </div>}
      {recovery.isPending && <p role="status" className="org-row org-meta">Checking confirmed learnings…</p>}
      {contextReviews.map(review => {
        const context = contexts.data?.contexts.find(item => item.contextId === review.contextId && item.revision === review.revision && item.assistantIds.includes(id));
        return <div key={review.decisionId} className="org-row org-form">
          <p><strong>Review changed context</strong></p>
          <p>{review.text}</p>
          <p>{context ? `Apply to the current version of ${context.name}?` : "The selected context has changed again or is unavailable. Retry recovery to check its current version."}</p>
          <button type="button" className="btn-outline" disabled={!idle || !context} onClick={() => {
            const { decisionId, learningDigest, contextId, revision } = review;
            recover({ decisionId, learningDigest, contextId, revision });
          }}>Confirm for this context</button>
        </div>;
      })}
      {(recovery.isError || (recovery.data?.pending ?? 0) > 0) && <div className="org-row org-form" role="status">
        <p>{(recovery.data?.tooLong ?? 0) > 0
          ? `${recovery.data?.tooLong} confirmed learning(s) are too long to recover. Check the decision log and shorten the rule or its note before recovering again.`
          : contextReviews.length ? "Review the changed context before applying its learning." : "Some confirmed learnings could not be recovered."}</p>
        <button type="button" className="btn-outline btn-row-level" disabled={!idle} onClick={() => recover(undefined)}>Retry recovery</button>
      </div>}
      {(fold.isError || done !== null) && (
        <p
          className="org-row org-meta m-0"
          role={fold.isError ? "alert" : "status"}
          data-testid={fold.isError ? "assistant-fold-error" : "assistant-fold-done"}
        >
          {fold.isError ? foldErrorText(fold.error) : done}
        </p>
      )}
      {(change.isError || lineDone !== null) && (
        <p
          className="org-row org-meta m-0"
          role={change.isError ? "alert" : "status"}
          data-testid={change.isError ? "assistant-line-error" : "assistant-line-done"}
        >
          {change.isError ? foldErrorText(change.error, change.variables?.verb ?? "save") : lineDone}
        </p>
      )}
      {showArchive && <AssistantLearningArchive lines={archivedLines} />}
    </Sheet>
  );
}


export function AssistantLearningArchive({ lines }: {lines: LearningLineView[]}) {
  if (!lines.length) return null;
  return <details className="assistant-learning-archive" data-testid="assistant-learned-archive">
    <summary>
      <Archive size={18} aria-hidden="true" />
      <div className="min-w-0">
        <strong>Archive ({lines.length})</strong>
        <p className="org-meta">Already in your active skill.</p>
      </div>
      <ChevronRight size={18} aria-hidden="true" />
    </summary>
    <ul className="org-rows m-0 list-none p-0">
      {lines.map(line => <li className="assistant-archive-line" key={`${line.line}-${line.hash}`}>
        <p>{learningLineWords(line.text) ?? line.text}</p>
        <LearningSource line={line} />
      </li>)}
    </ul>
    <p className="assistant-archive-note org-meta">Restoring an earlier skill can make these learnings available again.</p>
  </details>;
}
