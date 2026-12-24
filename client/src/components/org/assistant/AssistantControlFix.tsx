/*
 * AssistantControlFix — the assistant page's way to the skill check's model
 * step as a board task (assistant-sessions WU 9B; AS-9, decision 7, brief 6):
 *
 *   - the control hint's Fix: `leadwright skill check-task create <id>
 *     --control on` (the session puts the skill under control at the end);
 *   - the skill Edit's "run the model step": the same without control, the
 *     place a freshly created assistant runs it (WU 9A carry-over: the wizard
 *     cannot, before the assistant exists).
 *
 * Both go through the wizard's operator route (`POST /api/org/assistants/
 * skill-check-task`, operator secret server-side). The task lands on the
 * board as a draft; the page says so, and re-reads the control status.
 *
 * Leadwright does not refuse a second open skill-check task, so this
 * button must not invite one: a created task, a create still in flight, or a
 * create whose outcome is unknown, is remembered per assistant for the page session (`remembered`),
 * not per mounted button. Closing and reopening the skill dialog, or the
 * control hint re-rendering after a re-read, keeps the button disabled and
 * pointing to the board. A full page reload forgets it (known gap).
 *
 * The key is the assistant alone (WU 14C, from the WU 9B reviews): the server resolves the skill itself, the
 * request carries only the assistant, and the Fix (page skill) and the dialog's model step (its own local skill)
 * can name different skills while creating the same task, so a per-skill key could let both through. The key
 * is read at click time and travels with the mutation, so an outcome lands on the key the click was made under
 * even if a re-render changed the props meanwhile.
 */
import { useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useOrgChart } from "../../../hooks/useOrgChart";
import { assistantKeys } from "../../../lib/assistantApi";
import { postSkillCheckTask, wizardErrorText, writeOutcomeUnknown } from "../../../lib/assistantWizardApi";

// "pending" is set on the click, before the request leaves, so a second button for the same key is disabled while
// the first create is in flight (WU 9B 3f-bis doubt review: each button has its own mutation, so
// isPending alone would let the other one send a second task).
type Remembered = { kind: "pending" } | { kind: "created"; snapshotDirectory: string } | { kind: "unknown"; error: unknown };
const remembered = new Map<string, Remembered>();
const listeners = new Set<() => void>();

function setRemembered(key: string, value: Remembered | null): void {
  if (value === null) remembered.delete(key);
  else remembered.set(key, value);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test seam: forget every remembered create (module state outlives one test's render). */
export function resetCheckTaskMemory(): void {
  remembered.clear();
  for (const listener of listeners) listener();
}

export function CheckTaskButton({ assistantId, control, label, testId }: { assistantId: string; control: boolean; label: string; testId: string }) {
  const qc = useQueryClient();
  // Per assistant, not per kind: a Fix (control on) and the dialog's model step are both a skill-check task
  // for the same assistant, so either one created, or in flight, disables both.
  const key = assistantId;
  // Every mounted button for this key re-renders when any of them records an outcome.
  const memo = useSyncExternalStore(subscribe, () => remembered.get(key));
  const create = useMutation({
    mutationFn: (_clickKey: string) => postSkillCheckTask(assistantId, control),
    onSuccess: (reply, clickKey) => setRemembered(clickKey, { kind: "created", snapshotDirectory: reply.snapshotDirectory }),
    onError: (err, clickKey) => {
      // Nothing was written: offer the create again. Otherwise keep the button disabled.
      setRemembered(clickKey, writeOutcomeUnknown(err) ? { kind: "unknown", error: err } : null);
    },
    onSettled: (_reply, _err, clickKey) => {
      for (const queryKey of [assistantKeys.page(clickKey), assistantKeys.skill(clickKey), assistantKeys.overview(clickKey)]) void qc.invalidateQueries({ queryKey });
    },
  });
  if (memo?.kind === "created") {
    return (
      <span role="status" className="text-[12.5px] text-[var(--ink)]" data-testid={`${testId}-created`}>
        A skill-check task{control ? " with control on" : ""} is on the board as a draft; start it there.
        {control ? " The hint goes once the skill is under control." : " Its result updates the skill."}
        <span className="block mt-2">Private copy at submission:</span>
        <code className="block [overflow-wrap:anywhere]">{memo.snapshotDirectory}</code>
        <span className="block mt-2">On the host, copy these files into a separate folder to compare before replacing any live files.</span>
      </span>
    );
  }
  // While the OTHER button's create is pending, this button's own earlier "nothing written" error would sit beside a disabled button.
  const error = memo?.kind === "unknown" ? memo.error : create.isError && memo?.kind !== "pending" ? create.error : null;
  return (
    <>
      <button
        type="button"
        data-testid={testId}
        disabled={create.isPending || memo?.kind === "unknown" || memo?.kind === "pending"}
        aria-busy={create.isPending || memo?.kind === "pending" || undefined}
        onClick={() => {
          // Re-checked at click time: the store may have changed since this render.
          if (remembered.get(key) !== undefined) return;
          // Set synchronously, before the mutation's own (asynchronous) onMutate would run.
          setRemembered(key, { kind: "pending" });
          create.mutate(key);
        }}
        className="ax-btn2"
      >
        {create.isPending ? "Creating the task…" : label}
      </button>
      {error !== null ? (
        <span role="alert" className="text-[12px] text-[var(--color-error)]" data-testid={`${testId}-error`}>
          {wizardErrorText(error, true, "Look for the task on the board")}
        </span>
      ) : null}
    </>
  );
}

/** The older board workflow can edit its original skill. Shared changes use the
 * scope-bound improvement preview so every affected assistant can be reviewed. */
export function LegacySkillTask({ assistantId, skill, control, label, testId }: {
  assistantId: string; skill: string; control: boolean; label: string; testId: string;
}) {
  const chart = useOrgChart();
  const leads = chart.data?.leads;
  if (!leads || chart.isError || leads[assistantId]?.skill !== skill) {
    return <p className="org-meta">Skill ownership could not be confirmed.</p>;
  }
  const owners = Object.values(leads).filter((lead) => lead.skill === skill);
  if (owners.length !== 1) return <p className="org-meta">Use the improvement preview to review a change to this shared skill.</p>;
  return <details className="min-w-0">
    <summary className="btn-outline btn-row-level cursor-pointer">Advanced model task</summary>
    <p className="org-meta">Starting the board draft can use model credit and edit the original skill used by {leads[assistantId].name}.
      Leadwright saves a private copy of the skill folder when you submit the draft. The copy includes changes up to submission. The task leaves edits uncommitted.</p>
    <CheckTaskButton assistantId={assistantId} control={control} label={label} testId={testId} />
  </details>;
}
