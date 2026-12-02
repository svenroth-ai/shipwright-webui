/*
 * Step 5 — name, place, roots, budget, and Finish (WU 9A, AS-13). Finish is
 * `leadwright state create <id> --stdin` on the server, with the operator
 * secret (never in the browser). It shows its pending state, and the error
 * copy tells a network failure apart from a server that answered and refused
 * (WU B2 review carry-over). Roots and budget are shared with the assistant
 * page's Edit dialogs (`wizardFields.tsx`, WU 9B).
 */
import { wizardErrorText } from "../../../lib/assistantWizardApi";
import type { ExistingAssistant } from "./SkillStep";
import { WizardStep } from "./WizardStep";
import { buildAssistantRecord, finishCheck, type AssistantWizardAction, type AssistantWizardAnswers } from "./assistantWizardState";
import type { useCreateAssistant } from "./useAssistantWizardQueries";
import { BudgetField, RootsFields } from "./wizardFields";

interface PlaceStepProps {
  answers: AssistantWizardAnswers;
  dispatch: (a: AssistantWizardAction) => void;
  assistants: ExistingAssistant[];
  taskStatus: string | undefined;
  create: ReturnType<typeof useCreateAssistant>;
}

export function PlaceStep({ answers, dispatch, assistants, taskStatus, create }: PlaceStepProps) {
  const set = (patch: Partial<AssistantWizardAnswers>) => dispatch({ t: "set", patch });
  const check = finishCheck(answers, assistants.map((a) => a.id), taskStatus);
  const finish = () => {
    const { id, record } = buildAssistantRecord(answers);
    create.mutate({ id, record });
  };

  return (
    <WizardStep
      step={4}
      testId="assistant-wizard-step-place"
      question="Name, place, folders and budget"
      hint="Its working folder is made for it in Leadwright's leads folder. Folders below are what it may read and write besides that."
      onBack={() => dispatch({ t: "back" })}
      onNext={finish}
      nextLabel={create.isPending ? "Creating…" : "Finish"}
      nextDisabled={!check.ok || create.isPending || create.isSuccess}
      blocker={create.isPending ? "Leadwright is creating the assistant…" : check.blocker}
    >
      <label className="aw-label" htmlFor="assistant-wizard-name">
        Name
      </label>
      <input
        id="assistant-wizard-name"
        className="wz-input wz-line"
        data-testid="assistant-wizard-name"
        value={answers.name}
        onChange={(e) => dispatch({ t: "setName", name: e.target.value })}
      />
      <label className="aw-label" htmlFor="assistant-wizard-id">
        Id (lowercase, used in folder names)
      </label>
      <input
        id="assistant-wizard-id"
        className="wz-input wz-line"
        data-testid="assistant-wizard-id"
        value={answers.id}
        onChange={(e) => dispatch({ t: "setId", id: e.target.value })}
      />
      <label className="aw-label" htmlFor="assistant-wizard-reports-to">
        Place in the org chart
      </label>
      <select
        id="assistant-wizard-reports-to"
        data-testid="assistant-wizard-reports-to"
        value={answers.reportsTo ?? ""}
        onChange={(e) => set({ reportsTo: e.target.value === "" ? null : e.target.value })}
      >
        <option value="">Directly under you</option>
        {assistants.map((a) => (
          <option key={a.id} value={a.id}>
            Under {a.name}
          </option>
        ))}
      </select>
      <RootsFields answers={answers} set={set} />
      <BudgetField answers={answers} set={set} />
      {create.isError ? (
        <p className="aw-error" role="alert" data-testid="assistant-wizard-finish-error">
          {wizardErrorText(create.error, true)}
        </p>
      ) : null}
    </WizardStep>
  );
}
