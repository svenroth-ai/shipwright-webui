/*
 * Step 1 — what should it do (WU 9A, AS-13). The answer guides the operator
 * through the next steps and the flight plan. Leadwright's record has no
 * field for it yet (gap recorded in the iterate spec): it is not sent.
 */
import { WizardStep } from "./WizardStep";
import type { AssistantWizardAction, AssistantWizardAnswers } from "./assistantWizardState";

export function PurposeStep({ answers, dispatch }: { answers: AssistantWizardAnswers; dispatch: (a: AssistantWizardAction) => void }) {
  return (
    <WizardStep
      step={0}
      testId="assistant-wizard-step-purpose"
      question="What should it do?"
      hint="Say it in your own words. It guides the next steps; Leadwright does not store it. You pick or check the skill that does the job next."
      onNext={() => dispatch({ t: "next" })}
      nextDisabled={answers.purpose.trim() === ""}
    >
      <label className="sr-only" htmlFor="assistant-wizard-purpose">
        What it should do
      </label>
      <textarea
        id="assistant-wizard-purpose"
        className="wz-input"
        data-testid="assistant-wizard-purpose"
        placeholder="Plans our content every week from the topics we already have, asks me which items to take, and hands each chosen item to the writer."
        value={answers.purpose}
        onChange={(e) => dispatch({ t: "set", patch: { purpose: e.target.value } })}
      />
    </WizardStep>
  );
}
