/*
 * The phase list of the Continue Pipeline dialog: empty states, the single
 * ready phase, or a radio list when parallel branches are ready.
 */
import type { PhaseTask, RunConfigResponse } from "../../lib/run-config-v2";

export function ContinuePipelineBody({
  ready,
  runConfig,
  selectedId,
  onSelect,
}: {
  ready: PhaseTask[];
  runConfig: RunConfigResponse | undefined;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  if (!runConfig) {
    return (
      <p data-testid="continue-pipeline-empty" className="text-[13px] text-[var(--color-muted,#6b7280)]">
        Loading run-config…
      </p>
    );
  }
  if (runConfig.status !== "ok") {
    return (
      <p data-testid="continue-pipeline-empty" className="text-[13px] text-[var(--color-muted,#6b7280)]">
        No active v2 pipeline for this project ({runConfig.status}). Start one with{" "}
        <code className="rounded-[3px] bg-[var(--color-muted-bg,#ede8e1)] px-1 py-0.5 font-mono text-[12px]">
          /shipwright-run
        </code>
        .
      </p>
    );
  }
  if (ready.length === 0) {
    return (
      <p data-testid="continue-pipeline-empty" className="text-[13px] text-[var(--color-muted,#6b7280)]">
        Pipeline already past this phase — nothing to continue. Wait for the
        next phase to enter <code>awaiting_launch</code>, or use Master
        TaskCard recovery snippets if a task is stuck.
      </p>
    );
  }
  if (ready.length === 1) {
    const t = ready[0];
    return (
      <div
        data-testid={`continue-pipeline-single-${t.phaseTaskId}`}
        className="rounded-[var(--radius-button,8px)] border border-[var(--color-border,#e0dbd4)] bg-[var(--color-bg,#f9f6f3)] px-3 py-3 text-[13px]"
      >
        <PhaseRow task={t} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] text-[var(--color-muted,#6b7280)]">
        {ready.length} phase tasks are ready to launch (parallel branches).
        Pick which one to continue with:
      </p>
      <ul className="flex flex-col gap-1.5" role="radiogroup">
        {ready.map((t) => {
          const checked = selectedId === t.phaseTaskId;
          return (
            <li key={t.phaseTaskId}>
              <label
                data-testid={`continue-pipeline-option-${t.phaseTaskId}`}
                className={
                  "flex cursor-pointer items-start gap-2 rounded-[var(--radius-button,8px)] border-[1.5px] px-3 py-2 text-[13px] " +
                  (checked
                    ? "border-[var(--color-primary,#6b5e56)] bg-[var(--color-bg,#f9f6f3)]"
                    : "border-[var(--color-border,#e0dbd4)] hover:bg-[var(--color-muted-bg,#ede8e1)]")
                }
              >
                <input
                  type="radio"
                  name="continue-pipeline-target"
                  className="mt-1"
                  checked={checked}
                  onChange={() => onSelect(t.phaseTaskId)}
                />
                <div className="min-w-0 flex-1">
                  <PhaseRow task={t} />
                </div>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PhaseRow({ task }: { task: PhaseTask }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 font-medium text-[var(--color-text,#1a1a1a)]">
        <span>{task.phase}</span>
        {task.splitId && (
          <>
            <span className="text-[var(--color-muted,#6b7280)]">/</span>
            <span>{task.splitId}</span>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--color-muted,#6b7280)]">
        <span className="font-mono">{task.slashCommand}</span>
        <span>·</span>
        <span className="font-mono">{task.sessionUuid.slice(-8)}</span>
        {task.prerequisites.length > 0 && (
          <>
            <span>·</span>
            <span>
              {task.prerequisites.length} prereq
              {task.prerequisites.length === 1 ? "" : "s"} done
            </span>
          </>
        )}
      </div>
    </div>
  );
}

