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
 * create whose outcome is unknown, is remembered per assistant and skill for the page session (`remembered`),
 * not per mounted button. Closing and reopening the skill dialog, or the
 * control hint re-rendering after a re-read, keeps the button disabled and
 * pointing to the board. A full page reload forgets it (known gap).
 */
import { useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { assistantKeys } from "../../../lib/assistantApi";
import { postSkillCheckTask, wizardErrorText, writeOutcomeUnknown } from "../../../lib/assistantWizardApi";

// "pending" is set on the click, before the request leaves, so a second button for the same key is disabled while
// the first create is in flight (WU 9B 3f-bis doubt review: each button has its own mutation, so
// isPending alone would let the other one send a second task).
type Remembered = { kind: "pending" } | { kind: "created" } | { kind: "unknown"; error: unknown };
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

export function CheckTaskButton({ assistantId, skill, control, label, testId }: { assistantId: string; skill: string; control: boolean; label: string; testId: string }) {
  const qc = useQueryClient();
  // Per assistant and skill, not per kind: a Fix (control on) and the dialog's model step are both a
  // skill-check task for the same skill, so either one created, or in flight, disables both (doubt
  // review). After a switch to another skill, its own task is offered again.
  const key = `${assistantId}|${skill}`;
  // Every mounted button for this key re-renders when any of them records an outcome.
  const memo = useSyncExternalStore(subscribe, () => remembered.get(key));
  const create = useMutation({
    mutationFn: () => postSkillCheckTask(assistantId, control),
    onSuccess: () => setRemembered(key, { kind: "created" }),
    onError: (err) => {
      // Nothing was written: offer the create again. Otherwise keep the button disabled.
      setRemembered(key, writeOutcomeUnknown(err) ? { kind: "unknown", error: err } : null);
    },
    onSettled: () => {
      for (const queryKey of [assistantKeys.page(assistantId), assistantKeys.skill(assistantId), assistantKeys.control(assistantId)]) void qc.invalidateQueries({ queryKey });
    },
  });
  if (memo?.kind === "created") {
    return (
      <span role="status" className="text-[12.5px] text-[var(--ink)]" data-testid={`${testId}-created`}>
        A skill-check task{control ? " with control on" : ""} is on the board as a draft; start it there.
        {control ? " The hint goes once the skill is under control." : " Its result updates the skill."}
      </span>
    );
  }
  const error = memo?.kind === "unknown" ? memo.error : create.isError ? create.error : null;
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
          create.mutate();
        }}
        className="inline-flex items-center gap-1 rounded-[var(--radius-button,8px)] border border-[var(--line)] px-2 py-0.5 text-[12px] text-[var(--ink)] hover:bg-[var(--inset)] disabled:opacity-60 pointer-coarse:min-h-[44px]"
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
