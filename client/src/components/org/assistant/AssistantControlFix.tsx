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
 * button must not invite one: a created task, or a create whose outcome is
 * unknown, is remembered per assistant and skill for the page session (`remembered`),
 * not per mounted button. Closing and reopening the skill dialog, or the
 * control hint re-rendering after a re-read, keeps the button disabled and
 * pointing to the board. A full page reload forgets it (known gap).
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { assistantKeys } from "../../../lib/assistantApi";
import { postSkillCheckTask, wizardErrorText, writeOutcomeUnknown } from "../../../lib/assistantWizardApi";

type Remembered = { kind: "created" } | { kind: "unknown"; error: unknown };
const remembered = new Map<string, Remembered>();

/** Test seam: forget every remembered create (module state outlives one test's render). */
export function resetCheckTaskMemory(): void {
  remembered.clear();
}

export function CheckTaskButton({ assistantId, skill, control, label, testId }: { assistantId: string; skill: string; control: boolean; label: string; testId: string }) {
  const qc = useQueryClient();
  // Per assistant and skill, not per kind: a Fix (control on) and the dialog's model step are both a
  // skill-check task for the same skill, so either one created disables both (doubt review). After a
  // switch to another skill, its own task is offered again.
  const key = `${assistantId}|${skill}`;
  // Read on every render: the key changes when the assistant's skill does while this stays mounted.
  const [, rerender] = useState(0);
  const memo = remembered.get(key);
  const remember = (value: Remembered) => {
    remembered.set(key, value);
    rerender((n) => n + 1);
  };
  const create = useMutation({
    mutationFn: () => postSkillCheckTask(assistantId, control),
    onSuccess: () => remember({ kind: "created" }),
    onError: (err) => {
      if (writeOutcomeUnknown(err)) remember({ kind: "unknown", error: err });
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
        disabled={create.isPending || memo?.kind === "unknown"}
        aria-busy={create.isPending || undefined}
        onClick={() => create.mutate()}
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
