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
import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";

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
import { useWakeOptions } from "../../wizard/AssistantWizard/useAssistantWizardQueries";
import { ApproverField, BudgetField, OutputField, RootsFields, WakeFields } from "../../wizard/AssistantWizard/wizardFields";
import type { AssistantWizardAnswers } from "../../wizard/AssistantWizard/assistantWizardState";
import { answersFromSnapshot, changeFor, currentCron, snapshotLines } from "./assistantEditState";
import "../../wizard/IntentWizard/intent-wizard.css";
import "../../wizard/AssistantWizard/assistant-wizard.css";

/** One save of one group; re-reads the page's reads after it, whatever the outcome. */
export function useSaveSettings(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ group, rev, change }: { group: AssistantEditGroup; rev: number; change: Record<string, unknown> }) => saveAssistantSettings(id, group, rev, change),
    onSettled: (_data, _err, vars) => {
      void qc.invalidateQueries({ queryKey: assistantKeys.page(id) });
      if (vars.group === "skill") {
        void qc.invalidateQueries({ queryKey: assistantKeys.skill(id) });
        void qc.invalidateQueries({ queryKey: assistantKeys.control(id) });
      }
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
}

/** The dialog shell: Radix (focus trap, Escape, focus back to the Edit button), Ship's Log card. */
export function EditDialogFrame({ title, testId, onClose, children, footer }: EditDialogFrameProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          data-testid={testId}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[min(640px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-card,12px)] bg-[var(--color-surface,#ffffff)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
        >
          <div className="flex items-center gap-2 border-b border-[var(--color-border,#e0dbd4)] px-4 py-3">
            <Dialog.Title className="min-w-0 flex-1 text-[14px] font-semibold text-[var(--color-text,#1a1a1a)]">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="rounded-[6px] p-1 text-[var(--color-muted,#6b7280)] hover:bg-[var(--color-muted-bg,#ede8e1)] pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]">
                <X size={14} />
              </button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">{children}</div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-border,#e0dbd4)] px-4 py-3">{footer}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SaveButtons({ onCancel, onSave, disabled, pending, label = "Save" }: { onCancel: () => void; onSave: () => void; disabled: boolean; pending: boolean; label?: string }) {
  return (
    <>
      <button type="button" className="rounded-[var(--radius-button,8px)] border border-[var(--line)] px-3 py-1 text-[13px] pointer-coarse:min-h-[44px]" onClick={onCancel}>
        Cancel
      </button>
      <button
        type="button"
        data-testid="assistant-edit-save"
        disabled={disabled || pending}
        aria-busy={pending || undefined}
        onClick={onSave}
        className="rounded-[var(--radius-button,8px)] bg-[var(--accent)] px-3 py-1 text-[13px] font-medium text-white disabled:opacity-50 pointer-coarse:min-h-[44px]"
      >
        {pending ? "Saving…" : label}
      </button>
    </>
  );
}

const TITLES: Record<SettingsGroup, string> = {
  "wake-output": "When it wakes and what it hands on",
  approver: "Who approves its output",
  roots: "What it may read and write",
  budget: "Its weekly budget",
  status: "Active, inactive or archived",
};

export type SettingsGroup = "wake-output" | "approver" | "roots" | "budget" | "status";
type Status = AssistantSettingsSnapshot["status"];

/** One settings row's Edit dialog: the wizard step's fields, seeded from the page. */
export function SettingsEditDialog({ group, view, onClose }: { group: SettingsGroup; view: AssistantPageView; onClose: () => void }) {
  const navigate = useNavigate();
  const nameOf = (id: string) => (id === view.reportsTo?.id ? view.reportsTo.name : id === view.wake.from?.id ? view.wake.from.name : id);
  const [base, setBase] = useState<AssistantSettingsSnapshot>(() => snapshotFromView(view));
  const [answers, setAnswers] = useState<AssistantWizardAnswers>(() => answersFromSnapshot(base, nameOf));
  const [status, setStatus] = useState<Status>(base.status);
  const save = useSaveSettings(view.id);
  const options = useWakeOptions(group === "wake-output" ? view.id : undefined);
  const set = (patch: Partial<AssistantWizardAnswers>) => setAnswers((a) => ({ ...a, ...patch }));
  const conflict = save.isError ? conflictSnapshot(save.error) : null;
  const lost = save.isError && isConflict(save.error);
  const built = group === "status" ? ({ ok: true, change: { status } } as const) : changeFor(group, answers, base, view.reportsTo?.id ?? null);

  const restart = (snap: AssistantSettingsSnapshot) => {
    setBase(snap);
    setAnswers(answersFromSnapshot(snap, nameOf));
    setStatus(snap.status);
    save.reset();
  };
  const onSave = () => {
    if (!built.ok) return;
    save.mutate(
      { group, rev: base.rev, change: built.change },
      // An archived assistant leaves the chart, and so its page: back to the Org page.
      { onSuccess: () => (group === "status" && status === "archived" ? navigate("/org") : onClose()) },
    );
  };

  let fields: ReactNode;
  switch (group) {
    case "wake-output":
      fields = (
        <>
          <WakeFields answers={answers} set={set} options={options} currentCron={currentCron(base)} />
          <fieldset className="aw-fs">
            <legend>Hands on</legend>
            <OutputField answers={answers} set={set} />
          </fieldset>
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
      fields = <BudgetField answers={answers} set={set} />;
      break;
    case "status":
      fields = (
        <div role="radiogroup" aria-label="Status" className="flex flex-col gap-2 py-2">
          {(["active", "inactive", "archived"] as const).map((s) => (
            <label key={s} className="aw-row">
              <input type="radio" name="assistant-status" data-testid={`assistant-edit-status-${s}`} checked={status === s} onChange={() => setStatus(s)} />
              <span>{s === "active" ? "Active: it wakes and works" : s === "inactive" ? "Inactive: no beat, no wake (grey on the chart)" : "Archived: off the org chart; its history stays, Restore is on the Org page"}</span>
            </label>
          ))}
        </div>
      );
      break;
  }

  return (
    <EditDialogFrame
      title={TITLES[group]}
      testId={`assistant-edit-dialog-${group}`}
      onClose={onClose}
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
