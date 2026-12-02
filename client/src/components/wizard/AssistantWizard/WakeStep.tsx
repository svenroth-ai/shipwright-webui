/*
 * Step 4 — when it wakes, what it hands on, its stage, who approves (WU 9A,
 * AS-13, mockup 9). Wake is exactly one: a schedule, or one event from
 * `leadwright wake options --new` (every other assistant's declared output,
 * "Content plan approved — Content planner", plus the fixed events). Stage
 * starts at watches; in watches nobody approves, so "Approved by" is greyed
 * and not sent.
 */
import { wizardErrorText } from "../../../lib/assistantWizardApi";
import { WizardStep } from "./WizardStep";
import { SCHEDULE_OPTIONS, type AssistantWizardAction, type AssistantWizardAnswers, type Stage } from "./assistantWizardState";
import { useWakeOptions } from "./useAssistantWizardQueries";

const STAGES: Stage[] = ["watches", "proposes", "acts"];

export function WakeStep({ answers, dispatch }: { answers: AssistantWizardAnswers; dispatch: (a: AssistantWizardAction) => void }) {
  const options = useWakeOptions();
  const set = (patch: Partial<AssistantWizardAnswers>) => dispatch({ t: "set", patch });
  const eventKey = (type: string, from: string | null) => `${type}|${from ?? ""}`;
  const selectedEvent = answers.wakeEvent ? eventKey(answers.wakeEvent.type, answers.wakeEvent.from) : "";
  const watches = answers.stage === "watches";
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
      <fieldset className="aw-fs">
        <legend>Wakes</legend>
        <label className="aw-row">
          <input type="radio" name="aw-wake" data-testid="assistant-wizard-wake-schedule" checked={answers.wakeKind === "schedule"} onChange={() => set({ wakeKind: "schedule" })} />
          <span>On a schedule</span>
          <select
            aria-label="Schedule"
            data-testid="assistant-wizard-schedule"
            disabled={answers.wakeKind !== "schedule"}
            value={answers.scheduleKey}
            onChange={(e) => set({ scheduleKey: e.target.value })}
          >
            {SCHEDULE_OPTIONS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="aw-row">
          <input type="radio" name="aw-wake" data-testid="assistant-wizard-wake-event" checked={answers.wakeKind === "event"} onChange={() => set({ wakeKind: "event" })} />
          <span>When something happens</span>
          <select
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
            {options.data?.options.map((o) => (
              <option key={eventKey(o.type, o.from)} value={eventKey(o.type, o.from)}>
                {o.label}
                {o.sourceStatus === "inactive" ? " (wakes on an inactive assistant)" : ""}
              </option>
            ))}
          </select>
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

      <fieldset className="aw-fs">
        <legend>Hands on</legend>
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
        <div className="aw-row" role="radiogroup" aria-label="Stage">
          <span className="aw-label">Stage</span>
          {STAGES.map((s) => (
            <button
              type="button"
              key={s}
              role="radio"
              aria-checked={answers.stage === s}
              className={answers.stage === s ? "aw-seg on" : "aw-seg"}
              data-testid={`assistant-wizard-stage-${s}`}
              onClick={() => set({ stage: s })}
            >
              {s}
            </button>
          ))}
        </div>
        <p className="aw-muted">New assistants start in watches; you may start higher.</p>
        <label className="aw-row">
          <span className="aw-label">Approved by</span>
          <select
            aria-label="Approved by"
            data-testid="assistant-wizard-approver"
            disabled={watches}
            aria-disabled={watches}
            value={answers.approver}
            onChange={(e) => set({ approver: e.target.value === "superior" ? "superior" : "you" })}
          >
            <option value="you">You</option>
            <option value="superior">The assistant above it</option>
          </select>
          <span className="aw-muted">never itself</span>
        </label>
        <p className="aw-muted">In watches nobody approves: it only reads and learns. An output counts once approved.</p>
      </fieldset>
    </WizardStep>
  );
}
