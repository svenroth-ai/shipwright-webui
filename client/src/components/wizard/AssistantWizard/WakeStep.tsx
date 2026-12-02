/*
 * Step 4 — when it wakes, what it hands on, its stage, who approves (WU 9A,
 * AS-13, mockup 9). Wake is exactly one: a schedule, or one event from
 * `leadwright wake options --new` (every other assistant's declared output,
 * "Content plan approved — Content planner", plus the fixed events). Stage
 * starts at watches; in watches nobody approves, so "Approved by" is greyed
 * and not sent. The fields are shared with the assistant page's Edit
 * dialogs (`wizardFields.tsx`, WU 9B).
 */
import { WizardStep } from "./WizardStep";
import type { AssistantWizardAction, AssistantWizardAnswers } from "./assistantWizardState";
import { useWakeOptions } from "./useAssistantWizardQueries";
import { ApproverField, OutputField, StageField, WakeFields } from "./wizardFields";

export function WakeStep({ answers, dispatch }: { answers: AssistantWizardAnswers; dispatch: (a: AssistantWizardAction) => void }) {
  const options = useWakeOptions();
  const set = (patch: Partial<AssistantWizardAnswers>) => dispatch({ t: "set", patch });
  const wakeOk = answers.wakeKind === "schedule" || answers.wakeEvent !== null;
  const canNext = wakeOk && answers.outputName.trim() !== "";

  return (
    <WizardStep
      step={3}
      testId="assistant-wizard-step-wake"
      question="When does it wake, what does it hand on, who approves?"
      onBack={() => dispatch({ t: "back" })}
      onNext={() => dispatch({ t: "next" })}
      nextDisabled={!canNext}
      blocker={!wakeOk ? "Pick the event that wakes it." : "Say what it hands on."}
    >
      <WakeFields answers={answers} set={set} options={options} />

      <fieldset className="aw-fs">
        <legend>Hands on</legend>
        <OutputField answers={answers} set={set} />
        <StageField answers={answers} set={set} />
        <p className="aw-muted">New assistants start in watches; you may start higher.</p>
        <ApproverField answers={answers} set={set} />
        <p className="aw-muted">In watches nobody approves: it only reads and learns. An output counts once approved.</p>
      </fieldset>
    </WizardStep>
  );
}
