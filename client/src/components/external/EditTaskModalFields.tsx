/*
 * EditTaskModalFields — the field list rendered inside EditTaskModal's
 * scroll body. Split out of EditTaskModal.tsx (iterate-2026-08-16-
 * task-lifecycle-ux-fixes — the file crossed the 300-line bloat ceiling
 * once Autonomy support was added). Purely presentational: every value and
 * setter comes from `useEditTaskForm`.
 */
import type { ReactNode } from "react";

import type { ExternalTask, PhaseDefinition } from "../../lib/externalApi";
import { AutonomyToggle } from "./AutonomyToggle";
import { RuntimeToggle } from "./RuntimeToggle";
import { FieldLabel as Field } from "./NewIssueModal/FieldLabel";
import { SwDraftReopensLine } from "./SwDraftReopensLine";
import { DESCRIPTION_MAX_LENGTH } from "./NewIssueModal/SimpleFields";
import { WrappedSelect } from "../common/WrappedSelect";
import { TagChipsInput } from "../common/TagChipsInput";
import { useTagSuggestions } from "../../hooks/useTagSuggestions";
import type { UseEditTaskFormReturn } from "./useEditTaskForm";

// Codex Light §3 — same Codex-accurate hint copy as
// NewIssueModal/SimpleFields.tsx's AutonomyFieldFragment (Codex asks before
// acting/needing input in Guided vs runs unattended with `--yolo` in
// Autonomous) — kept in sync manually since the two forms don't share a
// component here, only the same underlying AutonomyToggle override props.
const CODEX_GUIDED_HINT = (
  <>
    <strong>Guided</strong>: Codex asks before it acts or when it needs your
    input — you respond in the terminal. Slower, full oversight.
  </>
);
const CODEX_AUTONOMOUS_HINT = (
  <>
    <strong>Autonomous</strong>: Codex runs through AskUser defaults without
    pausing. Fastest; good for well-scoped work you trust to its spec.
  </>
);

const inputCls =
  "w-full rounded-[var(--radius-button,8px)] border-[1.5px] border-[var(--surface-form-line,#847a75)] bg-white px-3 py-2 text-[13px] pointer-coarse:text-[16px] outline-none focus:border-[var(--color-primary,#6b5e56)]";

function taskStateLabel(state: { label: string; unknown?: boolean } | undefined) {
  return state?.unknown ? `${state.label} (removed)` : state?.label;
}

/** Read-only value display for a frozen field on a started task. */
function readonlyValue(field: string, value: string): ReactNode {
  return (
    <div
      data-testid={`edit-task-readonly-${field}`}
      className="rounded-[var(--radius-button,8px)] border border-dashed border-[var(--surface-form-line,#847a75)] bg-[var(--surface-form-sunken,#e4dfda)] px-3 py-2 text-[13px] text-[var(--body,#44403c)]"
    >
      {value.trim().length > 0 ? value : "—"}
    </div>
  );
}

export function EditTaskModalFields({
  form,
  phases,
  task,
}: {
  form: UseEditTaskFormReturn;
  phases: PhaseDefinition[];
  task: ExternalTask;
}) {
  const { shows, editable } = form;
  const tagSuggestions = useTagSuggestions(task.projectId);
  return (
    <>
      {form.showsReopens && <SwDraftReopensLine task={task} onDrop={form.dropReopens} />}
      <Field label="Title" required>
        <input
          type="text"
          value={form.title}
          onChange={(e) => form.setTitle(e.target.value)}
          data-testid="edit-task-title-input"
          maxLength={200}
          className={inputCls}
          autoFocus
        />
      </Field>

      {/* iterate-2026-09-26-runtime-badge-and-leads-gate: with only one
          runtime configured there's no choice left to make, so the whole
          field (badge/toggle + label) is dropped rather than shown as a
          static, non-interactive bar. The readonly branch (task already
          started, runtime can no longer change) still reports the task's
          actual runtime regardless of availability — that's a historical
          fact about the task, not a live choice. The Codex Light limitation
          hint moved to Settings (CodexSettingsCardFields) — it described a
          global posture, not something that needs repeating on every task. */}
      {(!editable("runtime") || form.runtimeAvailability === "both") && (
        <Field label="Runtime">
          {editable("runtime") ? (
            <RuntimeToggle
              value={form.runtime}
              onChange={form.setRuntime}
              availability={form.runtimeAvailability}
            />
          ) : (
            readonlyValue(
              "runtime",
              form.runtime === "codex" ? "Codex" : "Claude",
            )
          )}
        </Field>
      )}

      {shows("phase") && (
        <Field label="Phase">
          {editable("phase") ? (
            <WrappedSelect fill
              selectedLabel={phases.find((p) => p.id === form.phaseId)?.label}
              value={form.phaseId}
              onChange={(e) => form.setPhaseId(e.target.value)}
              data-testid="edit-task-phase-select"
              className={inputCls}
            >
              <option value="">— none —</option>
              {phases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </WrappedSelect>
          ) : (
            readonlyValue("phase", task.phaseLabel ?? task.phase ?? "")
          )}
        </Field>
      )}

      {form.showAutonomyToggle && (
        <Field label="Autonomy">
          {editable("autonomy") ? (
            <AutonomyToggle
              value={form.autonomy}
              onChange={form.setAutonomy}
              {...(form.runtime === "codex"
                ? { guidedHint: CODEX_GUIDED_HINT, autonomousHint: CODEX_AUTONOMOUS_HINT }
                : {})}
            />
          ) : (
            readonlyValue(
              "autonomy",
              form.autonomy === "autonomous" ? "Autonomous" : "Guided",
            )
          )}
        </Field>
      )}

      {shows("description") && (
        <Field
          label="Description"
          hint={
            editable("description")
              ? `the first prompt ${form.runtime === "codex" ? "Codex" : "Claude"} sees · ${form.description.length}/${DESCRIPTION_MAX_LENGTH}`
              : undefined
          }
        >
          {editable("description") ? (
            <textarea
              value={form.description}
              onChange={(e) => form.setDescription(e.target.value)}
              data-testid="edit-task-description-input"
              maxLength={DESCRIPTION_MAX_LENGTH}
              className={`${inputCls} min-h-[96px] resize-y`}
            />
          ) : (
            readonlyValue("description", form.description)
          )}
        </Field>
      )}

      {shows("priority") && (
        <Field label="Priority">
          {editable("priority") ? (
            <select
              value={form.priority}
              onChange={(e) => form.setPriority(e.target.value)}
              data-testid="edit-task-priority-select"
              className={inputCls}
            >
              <option value="">— unset —</option>
              <option value="P0">P0 (critical)</option>
              <option value="P1">P1 (high)</option>
              <option value="P2">P2 (medium)</option>
              <option value="P3">P3 (low)</option>
            </select>
          ) : (
            readonlyValue("priority", form.priority)
          )}
        </Field>
      )}

      {shows("complexityHint") && (
        <Field label="Complexity hint">
          {editable("complexityHint") ? (
            <select
              value={form.complexityHint}
              onChange={(e) => form.setComplexityHint(e.target.value)}
              data-testid="edit-task-complexity-select"
              className={inputCls}
            >
              <option value="">— unset —</option>
              <option value="small">small</option>
              <option value="medium">medium</option>
              <option value="large">large</option>
            </select>
          ) : (
            readonlyValue("complexityHint", form.complexityHint)
          )}
        </Field>
      )}

      {shows("domain") && (
        <Field label="Domain" hint="routing key">
          <input
            type="text"
            value={form.domain}
            onChange={(e) => form.setDomain(e.target.value)}
            data-testid="edit-task-domain-input"
            placeholder="e.g. shipwright"
            className={inputCls}
          />
        </Field>
      )}

      {/* Task state — user-owned, content-level; NOT the session state. Never
          frozen (board metadata, not launch input), so it is always editable. */}
      <Field label="Task state" hint="your own status — separate from the session state">
        <WrappedSelect fill
          selectedLabel={taskStateLabel(form.taskStateOptions.find((s) => s.id === form.taskStateId))}
          value={form.taskStateId}
          onChange={(e) => form.setTaskStateId(e.target.value)}
          data-testid="edit-task-task-state-select"
          className={inputCls}
        >
          <option value="">— none —</option>
          {form.taskStateOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {taskStateLabel(s)}
            </option>
          ))}
        </WrappedSelect>
      </Field>

      {shows("tags") && (
        <Field label="Tags" hint="Enter or comma adds a tag">
          <TagChipsInput
            value={form.tagsRaw}
            onChange={form.setTagsRaw}
            suggestions={tagSuggestions}
            testId="edit-task-tags-input"
            placeholder="auth, billing"
          />
        </Field>
      )}

      {shows("blockedBy") && (
        <Field label="Blocked by" hint="taskIds, comma-separated">
          <input
            type="text"
            value={form.blockedByRaw}
            onChange={(e) => form.setBlockedByRaw(e.target.value)}
            data-testid="edit-task-blocked-by-input"
            placeholder="task-x, task-y"
            className={inputCls}
          />
        </Field>
      )}

      {form.error && (
        <div
          data-testid="edit-task-error"
          className="text-[12px] text-[var(--color-error,#DC2626)]"
        >
          {form.error}
        </div>
      )}
    </>
  );
}
