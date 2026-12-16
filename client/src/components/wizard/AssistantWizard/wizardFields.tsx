/*
 * wizardFields — the fields of the new-assistant wizard's steps 4 and 5, as
 * pieces both the wizard (WU 9A) and the assistant page's Edit dialogs (WU
 * 9B, AS-14: "every setting has an Edit that opens the same wizard step")
 * render. Each takes the wizard's answers and a patch setter, so a dialog
 * keeps its own copy of the answers and the wizard keeps its reducer.
 */
import type { UseQueryResult } from "@tanstack/react-query";
import { WrappedSelect } from "../../common/WrappedSelect";
import { SegmentedControl } from "../../common/SegmentedControl";

import { wizardErrorText, type WakeOptionsView } from "../../../lib/assistantWizardApi";
import { BUDGET_MODELS, budgetUsd, SCHEDULE_OPTIONS, type AssistantWizardAnswers, type Stage } from "./assistantWizardState";

type Set = (patch: Partial<AssistantWizardAnswers>) => void;

const STAGES: Stage[] = ["watches", "proposes", "acts"];
const BUDGET_MODEL_LABELS: Record<(typeof BUDGET_MODELS)[number], string> = {
  "claude-sonnet-5-5": "Sonnet 5.5",
};

/** The schedule key of a cron the four presets do not cover (an Edit keeps it unless the operator picks another). */
export const CURRENT_SCHEDULE_KEY = "current";

const eventKey = (type: string, from: string | null) => `${type}|${from ?? ""}`;

/** Wakes: exactly one of a schedule or an event from Leadwright's picker. */
export function WakeFields({
  answers,
  set,
  options,
  currentCron,
  wrapSelectedLabels,
}: {
  answers: AssistantWizardAnswers;
  set: Set;
  options: UseQueryResult<WakeOptionsView>;
  /** An Edit's cron that is none of the presets: offered as "Keep the current schedule". */
  currentCron?: string | null;
  wrapSelectedLabels?: boolean;
}) {
  const selectedEvent = answers.wakeEvent ? eventKey(answers.wakeEvent.type, answers.wakeEvent.from) : "";
  const picked = answers.wakeEvent;
  const pickedOption = options.data?.options.find((o) => eventKey(o.type, o.from) === selectedEvent);
  const pickedListed = picked === null || pickedOption !== undefined;
  const eventLabel = pickedOption ? `${pickedOption.label}${pickedOption.sourceStatus === "inactive" ? " (wakes on an inactive assistant)" : ""}` : picked?.label;
  const keepLabel = currentCron ? `Keep the current schedule (${currentCron})` : undefined;
  return (
    <fieldset className="aw-fs">
      <legend>Wakes</legend>
      <label className="aw-row">
        <input type="radio" name="aw-wake" data-testid="assistant-wizard-wake-schedule" checked={answers.wakeKind === "schedule"} onChange={() => set({ wakeKind: "schedule" })} />
        <span>On a schedule</span>
        <WrappedSelect
          wrap={wrapSelectedLabels ?? false}
          selectedLabel={wrapSelectedLabels && answers.scheduleKey === CURRENT_SCHEDULE_KEY ? keepLabel : undefined}
          aria-label="Schedule"
          data-testid="assistant-wizard-schedule"
          disabled={answers.wakeKind !== "schedule"}
          value={answers.scheduleKey}
          onChange={(e) => set({ scheduleKey: e.target.value })}
        >
          {currentCron ? <option value={CURRENT_SCHEDULE_KEY}>{keepLabel}</option> : null}
          {SCHEDULE_OPTIONS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </WrappedSelect>
      </label>
      <label className="aw-row">
        <input type="radio" name="aw-wake" data-testid="assistant-wizard-wake-event" checked={answers.wakeKind === "event"} onChange={() => set({ wakeKind: "event" })} />
        <span>When something happens</span>
        <WrappedSelect
          wrap={wrapSelectedLabels ?? false}
          selectedLabel={wrapSelectedLabels ? eventLabel : undefined}
          aria-label="Event"
          data-testid="assistant-wizard-event"
          disabled={answers.wakeKind !== "event" || !options.data}
          value={selectedEvent}
          onChange={(e) => {
            const o = options.data?.options.find((x) => eventKey(x.type, x.from) === e.target.value);
            set({ wakeEvent: o ? { type: o.type, from: o.from, label: o.label } : null });
          }}
        >
          <option value="">Pick an event</option>
          {/* An Edit's current event that the picker no longer offers stays visible until another is picked. */}
          {!pickedListed && picked ? <option value={selectedEvent}>{picked.label}</option> : null}
          {options.data?.options.map((o) => (
            <option key={eventKey(o.type, o.from)} value={eventKey(o.type, o.from)}>
              {o.label}
              {o.sourceStatus === "inactive" ? " (wakes on an inactive assistant)" : ""}
            </option>
          ))}
        </WrappedSelect>
      </label>
      {options.isPending ? (
        <p className="aw-pending" role="status" data-testid="assistant-wizard-wake-pending">
          Asking Leadwright which events it can wake on…
        </p>
      ) : null}
      {options.isError ? (
        <p className="aw-error" role="alert" data-testid="assistant-wizard-wake-error">
          {wizardErrorText(options.error)} A schedule still works.
        </p>
      ) : null}
    </fieldset>
  );
}

/** Hands on: the one output it declares. */
export function OutputField({ answers, set }: { answers: AssistantWizardAnswers; set: Set }) {
  return (
    <>
      <label className="aw-label" htmlFor="assistant-wizard-output">
        Output (the one thing it hands on)
      </label>
      <input
        id="assistant-wizard-output"
        className="wz-input wz-line"
        data-testid="assistant-wizard-output"
        placeholder="content plan"
        value={answers.outputName}
        onChange={(e) => set({ outputName: e.target.value })}
      />
    </>
  );
}

export function StageField({ answers, set }: { answers: AssistantWizardAnswers; set: Set }) {
  return (
    <div className="aw-row">
      <span className="aw-label">Stage</span>
      <SegmentedControl
        manual
        label="Stage"
        value={answers.stage}
        onChange={(stage) => set({ stage })}
        options={STAGES.map((s) => ({ value: s, label: s, testId: `assistant-wizard-stage-${s}` }))}
      />
    </div>
  );
}

/** Approved by: you, or the assistant above it; greyed in watches (nobody approves there). */
export function ApproverField({ answers, set, superiorName }: { answers: AssistantWizardAnswers; set: Set; superiorName?: string | null }) {
  const watches = answers.stage === "watches";
  const superiorLabel = superiorName ? `${superiorName}, the assistant above it` : "The assistant above it";
  const wrappedValue = superiorName && answers.approver === "superior" ? superiorLabel : null;
  return (
    <label className="aw-row">
      <span className="aw-label">Approved by</span>
      <WrappedSelect
        wrap={Boolean(superiorName)}
        selectedLabel={wrappedValue ?? undefined}
        aria-label="Approved by"
        data-testid="assistant-wizard-approver"
        disabled={watches}
        aria-disabled={watches}
        value={answers.approver}
        onChange={(e) => set({ approver: e.target.value === "superior" ? "superior" : "you" })}
      >
        <option value="you">You</option>
        {superiorName !== null ? <option value="superior">{superiorLabel}</option> : null}
      </WrappedSelect>
      <span className="aw-muted">never itself</span>
    </label>
  );
}

/** May read / may write: one absolute folder per line. */
export function RootsFields({ answers, set }: { answers: AssistantWizardAnswers; set: Set }) {
  return (
    <>
      <label className="aw-label" htmlFor="assistant-wizard-read-roots">
        May read (one absolute folder per line)
      </label>
      <textarea
        id="assistant-wizard-read-roots"
        className="wz-input aw-small"
        data-testid="assistant-wizard-read-roots"
        value={answers.readRoots}
        onChange={(e) => set({ readRoots: e.target.value })}
      />
      <label className="aw-label" htmlFor="assistant-wizard-write-roots">
        May write (one absolute folder per line)
      </label>
      <textarea
        id="assistant-wizard-write-roots"
        className="wz-input aw-small"
        data-testid="assistant-wizard-write-roots"
        value={answers.writeRoots}
        onChange={(e) => set({ writeRoots: e.target.value })}
      />
    </>
  );
}

export function BudgetField({ answers, set }: { answers: AssistantWizardAnswers; set: Set }) {
  return (
    <>
      <label className="aw-label" htmlFor="assistant-wizard-budget">
        Weekly budget in USD (empty for no cap, 0 to stop starts)
      </label>
      <input
        id="assistant-wizard-budget"
        className="wz-input wz-line"
        data-testid="assistant-wizard-budget"
        inputMode="decimal"
        value={answers.budgetUsd}
        onChange={(e) => set({ budgetUsd: e.target.value })}
      />
      {(budgetUsd(answers.budgetUsd) ?? 0) > 0 && (
        <>
          <label className="aw-label" htmlFor="assistant-budget-model">Claude model for capped starts</label>
          <WrappedSelect wrap={false} id="assistant-budget-model" className="sw-select wz-input wz-line"
            value={answers.budgetModel} onChange={(e) => set({ budgetModel: e.target.value })}>
            <option value="">Choose a model</option>
            {BUDGET_MODELS.map((model) => <option key={model} value={model}>{BUDGET_MODEL_LABELS[model]}</option>)}
          </WrappedSelect>
          <p className="org-meta mt-2">The rolling limit uses API list-price equivalents to check new starts and resumes. Costs can continue during a running session.</p>
        </>
      )}
    </>
  );
}
