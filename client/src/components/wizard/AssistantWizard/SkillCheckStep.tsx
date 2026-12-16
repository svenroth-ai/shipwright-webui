/*
 * Step 3 — the skill check (WU 9A, AS-13, brief 6). The deterministic steps
 * run synchronously through `leadwright skill check` the moment the step
 * opens; no task exists for them, so their result shows first. Only the LLM
 * intent/upgrade step runs as a board task (`leadwright skill check-task
 * create`), and only when the operator asks for it; while that task runs the
 * wizard cannot finish (`finishCheck`).
 *
 * Gap (recorded in the iterate spec): Leadwright creates the task for the
 * assistant that already has the skill, so for a skill no assistant has yet
 * the CLI refuses it and this step says so; the intent step then runs from
 * the assistant's page once it exists.
 *
 * WU 9B (from the 9A review): a create whose outcome is unknown keeps the
 * button disabled and points to the board (a second click could make a
 * second task); "stop waiting" is offered whenever the task is not done or
 * failed, not only after failed reads, so a task that stays pending never
 * blocks Finish for good; a task created for another skill than the one
 * checked now says which skill it is for.
 */
import { useEffect } from "react";

import { wizardErrorText, writeOutcomeUnknown, type CheckTaskResultView } from "../../../lib/assistantWizardApi";
import type { ExistingAssistant } from "./SkillStep";
import { IntentPanel } from "./IntentPanel";
import { WizardStep } from "./WizardStep";
import { skillCheckTarget, type AssistantWizardAction, type AssistantWizardAnswers } from "./assistantWizardState";
import { useCreateCheckTask, useSkillCheck } from "./useAssistantWizardQueries";

interface SkillCheckStepProps {
  answers: AssistantWizardAnswers;
  assistants: ExistingAssistant[];
  dispatch: (a: AssistantWizardAction) => void;
  task: { data: CheckTaskResultView | undefined; error: unknown; pollingStopped?: boolean; refetch?: () => void };
  /** Owned by the wizard root so a reply after leaving this step still records the task. */
  createTask: ReturnType<typeof useCreateCheckTask>;
}

export function SkillCheckStep({ answers, assistants, dispatch, task, createTask }: SkillCheckStepProps) {
  const target = skillCheckTarget(answers.skillChoice);
  const check = useSkillCheck(target);
  const data = check.data;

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
      hint="It reads the skill and shows what it does in the skill check's own terms. Nothing is saved until you finish."
      onBack={() => dispatch({ t: "back" })}
      onNext={() => dispatch({ t: "next" })}
      nextDisabled={!data || createTask.isPending}
    >
      {check.isPending && target !== null ? (
        <p className="aw-pending" role="status" data-testid="assistant-wizard-check-pending">
          Checking the skill… The deterministic steps run now, including the skill&apos;s own tests, which can take a minute or two.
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
          <p className="aw-muted">Use the checked skill as it is. Improvements are optional and available after saving.</p>
          <IntentPanel intent={data.intent} kept={answers.keptNonGoals} onToggle={toggle} testId="assistant-wizard-check-result" />
          <p className="aw-muted" data-testid="assistant-wizard-control">
            {data.underControl
              ? data.changedSinceControl
                ? "The skill is under control, but it changed since. Better check it again."
                : "The skill is under control."
              : "Better put the skill under control (a hint, not a requirement)."}
          </p>
          <IntentTaskBox answers={answers} assistants={assistants} dispatch={dispatch} task={task} createTask={createTask} skill={data.skill} />
        </>
      ) : null}
    </WizardStep>
  );
}

function IntentTaskBox({
  answers,
  assistants,
  dispatch,
  task,
  createTask,
  skill,
}: SkillCheckStepProps & { skill: string }) {
  const owners = assistants.filter((assistant) => assistant.skill === skill);
  const owner = owners.length === 1 ? owners[0] : undefined;
  // A task the operator stopped waiting for counts only for its own skill; another skill gets its own create.
  if (answers.checkTaskId === null && answers.detachedTaskId !== null && (answers.checkTaskSkill === null || answers.checkTaskSkill === skill)) {
    return (
      <div className="aw-box" data-testid="assistant-wizard-intent-task" data-status="detached">
        <p>An intent task for /{answers.checkTaskSkill ?? skill} is already on the board; the wizard no longer waits for it.</p>
      </div>
    );
  }
  if (answers.checkTaskId === null) {
    // The create may have made a task: never invite a second one; the board shows it.
    const unknown = createTask.isError && writeOutcomeUnknown(createTask.error);
    if (!owner) return null;
    return (
      <details className="aw-box" data-testid="assistant-wizard-intent-task">
        <summary className="btn-outline btn-row-level cursor-pointer">Advanced model task</summary>
        <p className="aw-muted" data-testid="assistant-wizard-intent-task-owner">
          This creates a board draft for {owner.name}. Starting the draft can use model credit and edit the original skill.
          The task leaves edits uncommitted.
        </p>
        <button
          type="button"
          className="aw-link"
          data-testid="assistant-wizard-intent-task-create"
          disabled={createTask.isPending || unknown}
          onClick={() => createTask.mutate(owner.id)}
        >
          {createTask.isPending ? "Creating the task…" : "Run the intent step as a task"}
        </button>
        {createTask.isError ? (
          <p className="aw-error" role="alert" data-testid="assistant-wizard-intent-task-error">
            {wizardErrorText(createTask.error, true, "Look for the task on the board")}
          </p>
        ) : null}
      </details>
    );
  }
  const status = task.data?.status;
  const waiting = status !== "done" && status !== "failed";
  const otherSkill = answers.checkTaskSkill !== null && answers.checkTaskSkill !== skill ? answers.checkTaskSkill : null;
  return (
    <div className="aw-box" data-testid="assistant-wizard-intent-task" data-status={status ?? "unknown"}>
      {otherSkill !== null ? (
        <p className="aw-muted" data-testid="assistant-wizard-intent-task-other-skill">
          This intent task is for /{otherSkill}, not for the skill checked above.
        </p>
      ) : null}
      {status === undefined && !task.error ? <p role="status">Asking Leadwright about the intent step…</p> : null}
      {task.error ? <p className="aw-error">{wizardErrorText(task.error)} Finish waits until the intent step&apos;s state is known.</p> : null}
      {status === "pending" ? <p role="status">The intent step is running as a task on the board. Finish waits until it is done.</p> : null}
      {status === "failed" ? <p className="aw-error">The intent step failed. You can still finish with the check above.</p> : null}
      {status === "done" && task.data ? (
        <>
          <p>
            <b>The intent step is done.</b>
            {task.data.skillCommit ? ` Skill commit ${task.data.skillCommit.slice(0, 12)}.` : " Nothing was committed."}
          </p>
          {task.data.changed.length > 0 ? (
            <ul data-testid="assistant-wizard-intent-changed">
              {task.data.changed.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          ) : null}
          {task.data.intent ? <IntentPanel intent={task.data.intent} testId="assistant-wizard-intent-result" /> : null}
          {task.data.resultProblem ? <p className="aw-error">Its result file is missing or could not be read.</p> : null}
        </>
      ) : null}
      {task.pollingStopped && status !== "done" && status !== "failed" ? (
        <button type="button" className="aw-link" data-testid="assistant-wizard-intent-task-reread" onClick={() => task.refetch?.()}>
          Read its state again
        </button>
      ) : null}{" "}
      {waiting ? (
        <button
          type="button"
          className="aw-link"
          data-testid="assistant-wizard-intent-task-detach"
          onClick={() => dispatch({ t: "set", patch: { checkTaskId: null, detachedTaskId: answers.checkTaskId } })}
        >
          {task.pollingStopped ? "Its state cannot be read: stop waiting for it" : "Stop waiting for it"} (the task stays on the board)
        </button>
      ) : null}
    </div>
  );
}
