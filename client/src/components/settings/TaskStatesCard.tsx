/*
 * Settings card — "Task states" (GitHub #660).
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * The user-maintained list of content-level states a task can carry (Paused,
 * Under review, …) — separate from the technical SESSION state the app derives
 * from Claude. The three locked entries mirror the board columns; they are
 * shown for orientation and are not editable or selectable per task yet (the
 * column stays the user's drag-and-drop choice).
 *
 * Edits are local until "Save"; deleting an entry that tasks still use is safe
 * — those tasks keep their id and render a neutral grey badge.
 */
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Lock, Plus, Trash2 } from "lucide-react";

import { useSaveTaskStates, useTaskStates } from "../../hooks/useTaskStates";
import {
  MAX_CUSTOM_TASK_STATES,
  MAX_TASK_STATE_LABEL,
  TASK_STATE_COLORS,
  taskStateBadgeStyle,
  taskStateHex,
  type TaskStateColor,
  type TaskStateDef,
} from "../../lib/taskStates";

type Row = { id: string; label: string; color: TaskStateColor };

const inputCls =
  "rounded-[var(--radius-button,8px)] border border-[var(--color-border)] bg-white px-2 py-1 text-sm text-[var(--color-text)]";

export function TaskStatesCard() {
  const { data: list, isLoading, isError } = useTaskStates();
  const save = useSaveTaskStates();
  const [rows, setRows] = useState<Row[]>([]);
  const [dirty, setDirty] = useState(false);

  const builtins = (list ?? []).filter((s: TaskStateDef) => s.builtin);
  useEffect(() => {
    if (!list || dirty) return;
    setRows(list.filter((s) => !s.builtin).map((s) => ({ id: s.id, label: s.label, color: s.color })));
  }, [list, dirty]);

  const edit = (next: Row[]) => {
    if (save.isPending) return; // a PUT replaces the whole list — never overlap two
    setRows(next);
    setDirty(true);
    save.reset();
  };
  const patchRow = (i: number, p: Partial<Row>) => edit(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    edit(next);
  };
  const labels = rows.map((r) => r.label.trim().toLowerCase());
  const invalid = rows.some(
    (r, i) =>
      r.label.trim().length === 0 ||
      labels.indexOf(r.label.trim().toLowerCase()) !== i ||
      builtins.some((b) => b.label.toLowerCase() === r.label.trim().toLowerCase()),
  );

  return (
    <section
      className="settings-card flex flex-col gap-3"
      style={{
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: "var(--radius-md, 12px)",
        padding: "20px",
      }}
      data-testid="task-states-card"
    >
      <h2 className="font-semibold" style={{ fontSize: "15px", color: "var(--color-text)", margin: 0 }}>Task states</h2>
      <div className="settings-surface">
          <p className="settings-intro settings-intro--0 text-sm text-[var(--color-muted)]" data-settings-help="task-state-add">
            Your own words for where a task stands (e.g. Paused, Under review). Set per task in its
            Edit dialog or card menu and filter the board by them. Not to be confused with the
            <strong> session state</strong> (Active, Idle, …), which the app derives from Claude.
          </p>

        {isLoading && <p className="text-sm text-[var(--color-muted)]">Loading…</p>}
        {isError && <p className="text-sm text-[var(--color-danger,#b91c1c)]">Could not load the task states.</p>}

        <ul className="ts-list" data-testid="task-states-list">
          {builtins.map((b) => (
            <li key={b.id} className="ts-row ts-row--fixed" data-testid={`task-state-builtin-${b.id}`}>
              <Lock size={13} aria-hidden className="text-[var(--color-muted)]" />
              <span className="sw-chip rounded-full px-2 py-0.5 text-[12px] font-semibold" style={{ ...taskStateBadgeStyle(b.color), ["--dot-c" as string]: taskStateHex(b.color) }}>
                {b.label}
              </span>
              <span className="text-xs text-[var(--color-muted)]">board column — fixed</span>
            </li>
          ))}
          {rows.map((r, i) => (
            <li key={r.id} className="ts-row" data-testid={`task-state-row-${r.id}`}>
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: taskStateHex(r.color) }}
                aria-hidden
              />
              <input
                className={`${inputCls} w-[200px]`}
                value={r.label}
                maxLength={MAX_TASK_STATE_LABEL}
                aria-label={`Name of task state ${i + 1}`}
                onChange={(e) => patchRow(i, { label: e.target.value })}
                data-testid={`task-state-label-${r.id}`}
              />
              <select
                className={inputCls}
                value={r.color}
                aria-label={`Colour of ${r.label || "task state"}`}
                onChange={(e) => patchRow(i, { color: e.target.value as TaskStateColor })}
                data-testid={`task-state-color-${r.id}`}
              >
                {TASK_STATE_COLORS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <span className="ts-row-buttons">
                <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="p-1 disabled:opacity-30 pointer-coarse:min-w-[44px]">
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  aria-label="Move down"
                  disabled={i === rows.length - 1}
                  onClick={() => move(i, 1)}
                  className="p-1 disabled:opacity-30 pointer-coarse:min-w-[44px]"
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${r.label || "task state"}`}
                  onClick={() => edit(rows.filter((_, j) => j !== i))}
                  className="p-1 pointer-coarse:min-w-[44px] text-[var(--color-muted)] hover:text-[var(--color-danger,#b91c1c)]"
                  data-testid={`task-state-delete-${r.id}`}
                >
                  <Trash2 size={14} />
                </button>
              </span>
            </li>
          ))}
        </ul>

        <div className="ts-foot">
          <button
            type="button"
            disabled={rows.length >= MAX_CUSTOM_TASK_STATES}
            onClick={() => edit([...rows, { id: `new-${crypto.randomUUID().slice(0, 8)}`, label: "", color: "slate" }])}
            className="sw-btn inline-flex items-center justify-center gap-1 rounded-[var(--radius-button,8px)] border border-[var(--color-border)] px-3 py-1 text-sm disabled:opacity-40"
            data-testid="task-state-add"
          >
            <Plus size={14} /> Add state
          </button>
          <button
            type="button"
            disabled={!dirty || invalid || save.isPending}
            onClick={() =>
              save.mutate(
                // Rows created in this session carry a throwaway `new-…` id: let the server mint a real one.
                rows.map((r) => ({ id: r.id.startsWith("new-") ? "" : r.id, label: r.label.trim(), color: r.color })),
                { onSuccess: () => setDirty(false) },
              )
            }
            className="btn-primary"
            data-testid="task-state-save"
          >
            {save.isPending ? "Saving…" : "Save"}
          </button>
          {invalid && dirty && (
            <span className="ts-foot-note text-xs text-[var(--color-danger,#b91c1c)]" data-testid="task-state-invalid">
              Every state needs a unique name.
            </span>
          )}
          {save.isError && <span className="ts-foot-note text-xs text-[var(--color-danger,#b91c1c)]">{save.error.message}</span>}
          {save.isSuccess && !dirty && <span className="ts-foot-note text-xs text-[var(--color-muted)]">Saved.</span>}
        </div>
      </div>
    </section>
  );
}
