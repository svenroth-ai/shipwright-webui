import { BookOpen, Sparkles, ChevronRight } from "lucide-react";
import { StepDots } from "../IntentWizard/StepDots";
import { TOTAL_STEPS } from "./assistantWizardState";

export function PurposeStep({ start }: { start: (mode: "new" | "existing") => void }) {
  return <div className="wz-left wz-block org-card aw-creator" data-testid="assistant-wizard-step-purpose">
    <StepDots total={TOTAL_STEPS} current={0} />
    <h1 className="wz-q">How would you like to start?</h1>
    <p>Choose one skill for this assistant. You’ll set its access and budget later.</p>
    <div className="ac-options">
      <button type="button" onClick={() => start("new")}>
        <Sparkles aria-hidden="true" /><span><strong>Create a new skill</strong>
        Describe the job to Claude or continue your draft.</span><ChevronRight aria-hidden="true" />
      </button>
      <button type="button" onClick={() => start("existing")} data-testid="assistant-wizard-existing">
        <BookOpen aria-hidden="true" /><span><strong>Use an existing skill</strong>
        Pick a skill to use as it is or tailor a copy with Claude.</span><ChevronRight aria-hidden="true" />
      </button>
    </div>
  </div>;
}
