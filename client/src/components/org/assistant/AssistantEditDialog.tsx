/*
 * AssistantEditDialog — the assistant page's Edit dialogs (assistant-sessions
 * WU 9B, AS-14): every setting's Edit opens the same fields the new-assistant
 * wizard's step shows (`wizardFields.tsx`), in a dialog. Save sends one
 * group to `leadwright state update --group <g> --if-match <rev>` through
 * the server (operator secret server-side only), with the rev the dialog
 * started from.
 *
 * A second writer was faster (412): the dialog says so, shows the record as
 * Leadwright holds it now, writes nothing, and "Start again from this state"
 * reloads the fields and the rev from it. Every save, also a failed one
 * (a lost reply may have saved), re-reads the page through `assistantKeys`.
 * While the CLI runs, Save says so and cannot be clicked twice (brief 4b).
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { assistantKeys, type AssistantPageView } from "../../../lib/assistantApi";
import {
  conflictSnapshot,
  editErrorText,
  isConflict,
  saveAssistantSettings,
  snapshotFromView,
  type AssistantEditGroup,
  type AssistantSettingsSnapshot,
} from "../../../lib/assistantEditApi";
import { ORG_CHART_QUERY_KEY } from "../../../hooks/useOrgChart";
import { itemKeys } from "../../../lib/itemsApi";
import { DialogHeader } from "../../common/DialogHeader";
import { FormDialog } from "../../common/FormDialog";
import { ModalScrollBody } from "../../common/ModalScrollBody";
import { useReturnFocus } from "../../common/useReturnFocus";
import { useAssistantModelCatalogue } from "../../../hooks/useAssistantModelCatalogue";
import { useSettings as useGlobalSettings } from "../../../hooks/useSettings";
import { useWakeOptions } from "../../wizard/AssistantWizard/useAssistantWizardQueries";
import { ApproverField, BudgetField, OutputField, RootsFields, WakeFields } from "../../wizard/AssistantWizard/wizardFields";
import { modelBudgetBlocker, budgetUsd, type AssistantWizardAnswers } from "../../wizard/AssistantWizard/assistantWizardState";
import { AssistantFormGroup } from "./AssistantFormGroup";
import { answersFromSnapshot, changeFor, currentCron, snapshotLines } from "./assistantEditState";
import "../../wizard/IntentWizard/intent-wizard.css";
import "../../wizard/IntentWizard/intent-wizard-panels.css";
import "../../wizard/AssistantWizard/assistant-wizard.css";

/** One save of one group; re-reads the page, its skill and its control status after it, whatever the outcome (14B carry-over). */
export function useSaveSettings(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ group, rev, change }: { group: AssistantEditGroup; rev: number; change: Record<string, unknown> }) => saveAssistantSettings(id, group, rev, change),
    onSettled: (_reply, _error, { group }) => {
      if (group === "reporting" || group === "approver") {
        void qc.invalidateQueries({ queryKey: ORG_CHART_QUERY_KEY });
        void qc.invalidateQueries({ queryKey: itemKeys.list });
      }
      void qc.invalidateQueries({ queryKey: ["org-observation-catalog", id] });
      void qc.invalidateQueries({ queryKey: ["org", "assistants", "model-options", id] });
      void qc.invalidateQueries({ queryKey: ["assistant-chats", "options", id] });
      for (const queryKey of [assistantKeys.page(id), assistantKeys.skill(id), assistantKeys.overview(id)]) void qc.invalidateQueries({ queryKey });
    },
  });
}

/** "Someone else was faster": the record as it is now, and the way back to editing it. */
export function ConflictNotice({ snapshot, onRestart, nameOf }: { snapshot: AssistantSettingsSnapshot | null; onRestart?: () => void; nameOf?: (id: string) => string }) {
  return (
    <div className="aw-box" role="alert" data-testid="assistant-edit-conflict">
      <p>
        <b>412: someone else changed this assistant while the dialog was open.</b> Nothing you entered was saved.
      </p>
      {snapshot !== null ? (
        <>
          <p className="aw-muted">This is how it is now:</p>
          <dl className="m-0 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-[13px]" data-testid="assistant-edit-conflict-state">
            {snapshotLines(snapshot, nameOf).map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-[var(--muted)]">{label}</dt>
                <dd className="m-0 break-words">{value}</dd>
              </div>
            ))}
          </dl>
          {onRestart ? (
            <button type="button" className="aw-link mt-2" data-testid="assistant-edit-restart" onClick={onRestart}>
              Start again from this state
            </button>
          ) : null}
        </>
      ) : (
        <p className="aw-muted">Close the dialog; the page shows the new state.</p>
      )}
    </div>
  );
}

interface EditDialogFrameProps {
  title: string;
  testId: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  fit?: boolean;
  /** Keep a long-running consultation at full phone-sheet height. */
  fullSheet?: boolean;
}

/** The dialog shell (phone: a sheet from the bottom), with focus back to the Edit button. */
export function EditDialogFrame({ title, testId, onClose, children, footer, fit, fullSheet }: EditDialogFrameProps) {
  useReturnFocus();
  return (
    <FormDialog ground="leadwright"
      open
      onOpenChange={(open) => !open && onClose()}
      testId={testId}
      title={title}
      subtitle={fit ? "" : "Saved through Leadwright."}
      fit={fit && !fullSheet}
      sheetClassName="lw-task-form"
      className="shared-select-fields lw-task-form fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[min(640px,94vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-card,12px)] bg-[var(--color-surface,#ffffff)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
      header={<DialogHeader title={title} description={fit ? "" : "Saved through Leadwright."} />}
    >
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => e.preventDefault()}>
        <div className="flex min-h-0 flex-1 flex-col">
          <ModalScrollBody className="max-h-full gap-2">{children}</ModalScrollBody>
        </div>
        <div className="lw-task-form-footer flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-border,#e0dbd4)] px-4 py-3">{footer}</div>
      </form>
    </FormDialog>
  );
}

export function SaveButtons({ onCancel, onSave, disabled, pending, label = "Save" }: { onCancel: () => void; onSave: () => void; disabled: boolean; pending: boolean; label?: string }) {
  return (
    <>
      <button type="button" className="btn-outline btn-row-level" onClick={onCancel}>
        Cancel
      </button>
      <button
        type="button"
        data-testid="assistant-edit-save"
        disabled={disabled || pending}
        aria-busy={pending || undefined}
        onClick={onSave}
        className="btn-primary"
      >
        {pending ? "Saving…" : label}
      </button>
    </>
  );
}

const TITLES: Record<SettingsGroup, string> = {
  "wake-output": "When it runs and what it delivers",
  approver: "Who approves its output",
  roots: "What it may read and write",
  budget: "Models and budget",
};

/** The groups an Edit dialog changes; stage and status are changed on their rows (mockup 07). */
export type SettingsGroup = "wake-output" | "approver" | "roots" | "budget";

/** One settings row's Edit dialog: the wizard step's fields, seeded from the page. */
export function SettingsEditDialog({ group, view, onClose }: { group: SettingsGroup; view: AssistantPageView; onClose: () => void }) {
  const nameOf = (id: string) => (id === view.reportsTo?.id ? view.reportsTo.name : id === view.wake.from?.id ? view.wake.from.name : id);
  const [base, setBase] = useState<AssistantSettingsSnapshot>(() => snapshotFromView(view));
  const [answers, setAnswers] = useState<AssistantWizardAnswers>(() => answersFromSnapshot(base, nameOf));
  const save = useSaveSettings(view.id);
  const options = useWakeOptions(view.id, group === "wake-output");
  const set = (patch: Partial<AssistantWizardAnswers>) => setAnswers((a) => ({ ...a, ...patch }));
  const conflict = save.isError ? conflictSnapshot(save.error) : null;
  const lost = save.isError && isConflict(save.error);
  const change = changeFor(group, answers, base, view.reportsTo?.id ?? null);
  const catalogue = useAssistantModelCatalogue(group === "budget");
  const defaults = useGlobalSettings().data;
  const increased = (budgetUsd(answers.budgetUsd) ?? 0) > (base.budgetUsd ?? 0);
  const modelsChanged = answers.budgetModel !== (base.budgetModel ?? "") || answers.learningModel !== base.learningModel;
  const blocker = group === "budget" && (increased || modelsChanged) ? modelBudgetBlocker(answers, defaults, catalogue.data?.pricedModels) : undefined;
  const built = blocker ? { ok: false as const, blocker } : change;

  const restart = (snap: AssistantSettingsSnapshot) => {
    setBase(snap);
    setAnswers(answersFromSnapshot(snap, nameOf));
    save.reset();
  };
  const onSave = () => {
    if (!built.ok) return;
    save.mutate({ group, rev: base.rev, change: built.change }, { onSuccess: onClose });
  };

  let fields: ReactNode;
  switch (group) {
    case "wake-output":
      fields = (
        <>
          <WakeFields answers={answers} set={set} options={options} currentCron={currentCron(base)} structured={!!base.schedules} />
          <AssistantFormGroup className="aw-fs" title="What it delivers">
            <OutputField answers={answers} set={set} />
          </AssistantFormGroup>
        </>
      );
      break;
    case "approver":
      fields = (
        <>
          <ApproverField answers={answers} set={set} superiorName={view.reportsTo?.name ?? null} />
          <p className="aw-muted">{answers.stage === "watches" ? "In watches nobody approves: switch the stage first." : "You, or the assistant it reports to; never itself."}</p>
        </>
      );
      break;
    case "roots":
      fields = (
        <>
          <RootsFields answers={answers} set={set} />
          <p className="aw-muted">Besides these it always reads and writes its own working folder.</p>
        </>
      );
      break;
    case "budget":
      fields = (
        <BudgetField answers={answers} set={set} assistantId={view.id} />
      );
      break;
  }

  return (
    <EditDialogFrame
      title={TITLES[group]}
      testId={`assistant-edit-dialog-${group}`}
      onClose={onClose}
      fit={group === "budget"}
      footer={<SaveButtons onCancel={onClose} onSave={onSave} disabled={!built.ok || lost || (group === "approver" && answers.stage === "watches")} pending={save.isPending} />}
    >
      {fields}
      {!built.ok ? (
        <p className="aw-blocker" data-testid="assistant-edit-blocker">
          {built.blocker}
        </p>
      ) : null}
      {lost ? <ConflictNotice snapshot={conflict} nameOf={nameOf} onRestart={conflict ? () => restart(conflict) : undefined} /> : null}
      {save.isError && !lost ? (
        <p className="aw-error" role="alert" data-testid="assistant-edit-error">
          {editErrorText(save.error)}
        </p>
      ) : null}
    </EditDialogFrame>
  );
}
