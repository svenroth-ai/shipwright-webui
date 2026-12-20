/*
 * WizardStep — the frame every step of the new-assistant wizard shares
 * (WU 9A): step dots, the question, a hint, the body, Back / Next. Same
 * `.wz-*` idiom and buttons as the Intent Wizard shell.
 */
import type { ReactNode } from "react";

import { StepDots } from "../IntentWizard/StepDots";
import { WzOutline, WzPrimary } from "../IntentWizard/buttons";
import { TOTAL_STEPS } from "./assistantWizardState";

interface WizardStepProps {
  step: number;
  total?: number;
  testId: string;
  question: string;
  hint?: ReactNode;
  children: ReactNode;
  onBack?: () => void;
  onNext: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  /** Shown under the buttons when Next is disabled, so the operator knows why. */
  blocker?: string | null;
}

export function WizardStep({ step, total = TOTAL_STEPS, testId, question, hint, children, onBack, onNext, nextLabel = "Next", nextDisabled, blocker }: WizardStepProps) {
  return (
    <div className="wz-left wz-block org-card" data-testid={testId}>
      <span className="sr-only">
        Step {step + 1} of {total}
      </span>
      <StepDots total={total} current={step} />
      <h1 className="wz-q" tabIndex={total === TOTAL_STEPS ? undefined : -1}>{question}</h1>
      {hint ? <div className="wz-hint">{hint}</div> : null}
      {children}
      <div className="wz-foot">
        {onBack ? (
          <WzOutline data-testid="assistant-wizard-back" onClick={onBack}>
            Back
          </WzOutline>
        ) : null}
        <WzPrimary data-testid="assistant-wizard-next" disabled={nextDisabled} onClick={onNext}>
          {nextLabel}
        </WzPrimary>
      </div>
      {nextDisabled && blocker ? (
        <p className="aw-blocker" data-testid="assistant-wizard-blocker">
          {blocker}
        </p>
      ) : null}
    </div>
  );
}
