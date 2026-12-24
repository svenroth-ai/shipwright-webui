import { useEffect } from "react";
import { CheckTaskButton } from "../../org/assistant/AssistantControlFix";

import { wizardErrorText } from "../../../lib/assistantWizardApi";
import type { ExistingAssistant } from "./SkillStep";
import { IntentPanel } from "./IntentPanel";
import { WizardStep } from "./WizardStep";
import { skillCheckTarget, type AssistantWizardAction, type AssistantWizardAnswers } from "./assistantWizardState";
import { useSkillCheck } from "./useAssistantWizardQueries";

interface SkillCheckStepProps {
  answers: AssistantWizardAnswers;
  dispatch: (a: AssistantWizardAction) => void;
  onTailor: (base: string) => void;
  assistants: ExistingAssistant[];
}

export function SkillCheckStep({ answers, dispatch, onTailor, assistants }: SkillCheckStepProps) {
  const target = skillCheckTarget(answers.skillChoice);
  const check = useSkillCheck(target);
  const data = check.data;
  const owners = data ? assistants.filter((assistant) => assistant.skill === data.skill) : [];
  const soleOwner = owners.length === 1 ? owners[0] : undefined;

  useEffect(() => {
    if (data) dispatch({ t: "checked", skill: data.skill, nonGoals: data.intent.nonGoals.map((n) => n.id) });
  }, [data, dispatch]);

  const toggle = (id: string, keep: boolean) =>
    dispatch({ t: "set", patch: { keptNonGoals: keep ? [...answers.keptNonGoals, id] : answers.keptNonGoals.filter((k) => k !== id) } });

  return (
    <WizardStep
      step={2}
      testId="assistant-wizard-step-check"
      question="The skill check"
      nextLabel="Use skill as is"
      hint="Review what the skill does. You can use it without changing it."
      onBack={() => dispatch({ t: "back" })}
      onNext={() => dispatch({ t: "next" })}
      nextDisabled={!data}
    >
      {check.isPending && target !== null ? (
        <p className="aw-pending" role="status" data-testid="assistant-wizard-check-pending">
          Checking the skill and running its tests. This can take a minute or two.
        </p>
      ) : null}
      {check.isError ? (
        <div className="aw-error" role="alert" data-testid="assistant-wizard-check-error">
          {wizardErrorText(check.error)}{" "}
          <button type="button" className="aw-link" onClick={() => void check.refetch()}>
            Check again
          </button>
        </div>
      ) : null}
      {data ? (
        <>
          <p className="aw-muted">You can explore optional improvements after saving.</p>
          <IntentPanel intent={data.intent} kept={answers.keptNonGoals} onToggle={toggle} testId="assistant-wizard-check-result" />
          <p className="aw-muted" data-testid="assistant-wizard-control">
            {data.underControl
              ? data.changedSinceControl
                ? "The skill changed since it was approved. Review the changes before approving a new baseline."
                : "The skill matches its approved baseline."
              : "Setting an approved baseline is optional. It saves the checked skill so future checks can flag changes."}
          </p>
          <div className="aw-box">
            <p className="aw-muted">Claude can use these instructions to draft a new skill. Scripts, assets and reference files stay with the original.</p>
            <button type="button" className="btn-outline btn-row-level"
              onClick={() => onTailor(answers.skillChoice?.kind === "folder" ? answers.skillChoice.folder.trim() : data.skill)}>
              Create a new skill from these instructions
            </button>
          </div>
          {soleOwner && (
            <details className="aw-box">
              <summary className="btn-outline btn-row-level cursor-pointer">Analyse the existing skill’s intent</summary>
              <p className="aw-muted">Create a draft for {soleOwner.name}. Leadwright saves a private copy when you submit it. Starting it from the Board can use model credit and change the original.</p>
              <CheckTaskButton assistantId={soleOwner.id} control={false} label="Create protected Board draft" testId="assistant-wizard-intent-task-create" />
            </details>
          )}
        </>
      ) : null}
    </WizardStep>
  );
}
