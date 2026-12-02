/*
 * AssistantSkillEdit — the job card's single Edit (assistant-sessions WU 9B;
 * AS-14, AS-9, decision 2a.3): it opens the wizard's skill step as a dialog.
 *
 *   - Its skill now: the skill check's model step as a board task for this
 *     assistant (`CheckTaskButton`), the place a freshly created assistant
 *     runs it.
 *   - Another skill: the wizard's picker (`SkillPicker`), then the skill
 *     check (`leadwright skill check`, synchronous, with its pending state);
 *     only its result's "Use /<skill>" saves (`state update --group skill`
 *     with If-Match). A skill change never skips the check: Save does not
 *     exist before a result, and the server refuses a skill its check did not
 *     report (409 `skill_not_checked`).
 *
 * A lost race (412) shows the record as it is now, like every Edit.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { AssistantPageView } from "../../../lib/assistantApi";
import { editErrorText, conflictSnapshot, isConflict } from "../../../lib/assistantEditApi";
import { wizardErrorText } from "../../../lib/assistantWizardApi";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { IntentPanel } from "../../wizard/AssistantWizard/IntentPanel";
import { SkillPicker, skillChoiceReady, type ExistingAssistant } from "../../wizard/AssistantWizard/SkillStep";
import { skillCheckTarget, type SkillChoice } from "../../wizard/AssistantWizard/assistantWizardState";
import { useSkillCheck } from "../../wizard/AssistantWizard/useAssistantWizardQueries";
import { CheckTaskButton } from "./AssistantControlFix";
import { ConflictNotice, EditDialogFrame, SaveButtons, useSaveSettings } from "./AssistantEditDialog";

export function AssistantSkillEdit({ view, onClose }: { view: AssistantPageView; onClose: () => void }) {
  const chart = useOrgChart();
  // The skill the record holds: the page's, or a lost race's new one after "Start again".
  const [currentSkill, setCurrentSkill] = useState(view.skill);
  const others: ExistingAssistant[] = Object.entries(chart.data?.leads ?? {})
    .filter(([id, l]) => id !== view.id && l.skill !== currentSkill)
    .map(([id, l]) => ({ id, name: l.name, skill: l.skill }));
  const [choice, setChoice] = useState<SkillChoice | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [rev, setRev] = useState(view.rev);
  const qc = useQueryClient();
  const check = useSkillCheck(target);
  const save = useSaveSettings(view.id);

  const wanted = skillCheckTarget(choice);
  // A result counts only for the skill picked now, and only when it is another skill than the current one.
  const result = check.data && target !== null && target === wanted && !check.isFetching ? check.data : null;
  const same = result !== null && result.skill === currentSkill;
  const lost = save.isError && isConflict(save.error);
  const conflict = save.isError ? conflictSnapshot(save.error) : null;

  const pick = (c: SkillChoice) => {
    setChoice(c);
    save.reset();
  };
  // Every click runs the check for real: a cached result (the wizard's, or this dialog's earlier one)
  // may be older than the server's ledger entry or the skill itself (AS-14, code review).
  const runCheck = () => {
    if (wanted === null) return;
    if (wanted === target) void check.refetch();
    else {
      qc.removeQueries({ queryKey: ["org", "assistants", "skill-check", wanted], exact: true });
      setTarget(wanted);
    }
  };
  const onSave = () => {
    if (result === null || same) return;
    save.mutate({ group: "skill", rev, change: { skill: result.skill } }, { onSuccess: onClose });
  };

  return (
    <EditDialogFrame
      title="Its job: the skill"
      testId="assistant-edit-dialog-skill"
      onClose={onClose}
      footer={
        <SaveButtons
          onCancel={onClose}
          onSave={onSave}
          disabled={result === null || same || lost}
          pending={save.isPending}
          label={result !== null && !same ? `Use /${result.skill}` : "Use this skill"}
        />
      }
    >
      <section className="aw-box" data-testid="assistant-skill-now">
        <p>
          Its skill now: <b>/{currentSkill}</b>
        </p>
        <p className="aw-muted">The skill check&apos;s model step reads the skill with a model, improves its intent and fits it to how assistants run. It runs as a task on the board and may change and commit the skill.</p>
        <div className="flex flex-wrap items-center gap-2">
          <CheckTaskButton assistantId={view.id} skill={currentSkill} control={false} label="Run the model step as a task" testId="assistant-skill-model-step" />
        </div>
      </section>

      <h3 className="aw-label">Another skill</h3>
      <SkillPicker choice={choice} onPick={pick} assistants={others} />
      <button
        type="button"
        className="aw-link mt-2"
        data-testid="assistant-skill-check-run"
        disabled={!skillChoiceReady(choice) || check.isFetching}
        onClick={runCheck}
      >
        Run the skill check on it
      </button>
      {check.isFetching && target !== null ? (
        <p className="aw-pending" role="status" data-testid="assistant-skill-check-pending">
          Checking the skill… The deterministic steps run now, including the skill&apos;s own tests, which can take a minute or two.
        </p>
      ) : null}
      {check.isError && target === wanted && !check.isFetching ? (
        <p className="aw-error" role="alert" data-testid="assistant-skill-check-error">
          {wizardErrorText(check.error)}
        </p>
      ) : null}
      {result !== null ? (
        <div data-testid="assistant-skill-check-result">
          <IntentPanel intent={result.intent} testId="assistant-skill-check-intent" />
          <p className="aw-muted">
            {result.underControl ? (result.changedSinceControl ? "Under control, but it changed since." : "Under control.") : "Not under control (a hint, not a requirement)."}
          </p>
          <p className="aw-muted" data-testid="assistant-skill-check-verdict">
            {same ? `/${result.skill} is already its skill.` : `Saving switches it to /${result.skill}. Nothing changes before you click "Use /${result.skill}".`}
          </p>
        </div>
      ) : (
        <p className="aw-muted" data-testid="assistant-skill-check-needed">
          A skill change always goes through the skill check: Save becomes available once its result is shown.
        </p>
      )}
      {lost ? (
        <ConflictNotice
          snapshot={conflict}
          onRestart={
            conflict
              ? () => {
                  setRev(conflict.rev);
                  setCurrentSkill(conflict.skill);
                  save.reset();
                }
              : undefined
          }
        />
      ) : null}
      {save.isError && !lost ? (
        <p className="aw-error" role="alert" data-testid="assistant-edit-error">
          {editErrorText(save.error)}
        </p>
      ) : null}
    </EditDialogFrame>
  );
}
