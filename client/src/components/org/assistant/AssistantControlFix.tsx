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
 * board as a draft; the page says so, and re-reads the control status. A
 * create whose outcome is unknown keeps the button disabled and points to the
 * board: a second click could make a second task (WU 9A review).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { assistantKeys } from "../../../lib/assistantApi";
import { postSkillCheckTask, wizardErrorText, writeOutcomeUnknown } from "../../../lib/assistantWizardApi";

export function CheckTaskButton({ assistantId, control, label, testId }: { assistantId: string; control: boolean; label: string; testId: string }) {
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: () => postSkillCheckTask(assistantId, control),
    onSettled: () => {
      if (control) void qc.invalidateQueries({ queryKey: assistantKeys.control(assistantId) });
    },
  });
  if (create.isSuccess) {
    return (
      <span role="status" className="text-[12.5px] text-[var(--ink)]" data-testid={`${testId}-created`}>
        A skill-check task{control ? " with control on" : ""} is on the board as a draft; start it there.
        {control ? " The hint goes once the skill is under control." : " Its result updates the skill."}
      </span>
    );
  }
  const unknown = create.isError && writeOutcomeUnknown(create.error);
  return (
    <>
      <button
        type="button"
        data-testid={testId}
        disabled={create.isPending || unknown}
        aria-busy={create.isPending || undefined}
        onClick={() => create.mutate()}
        className="inline-flex items-center gap-1 rounded-[var(--radius-button,8px)] border border-[var(--line)] px-2 py-0.5 text-[12px] text-[var(--ink)] hover:bg-[var(--inset)] disabled:opacity-60 pointer-coarse:min-h-[44px]"
      >
        {create.isPending ? "Creating the task…" : label}
      </button>
      {create.isError ? (
        <span role="alert" className="text-[12px] text-[var(--color-error)]" data-testid={`${testId}-error`}>
          {wizardErrorText(create.error, true, "Look for the task on the board")}
        </span>
      ) : null}
    </>
  );
}
