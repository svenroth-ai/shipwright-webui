/*
 * TaskCardStateSubmenu — "Task state…" submenu of the card's ⋯ menu.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * The fast path for setting the user-owned TASK state without opening the Edit
 * dialog. Self-contained (own hooks) and passed into <TaskCardMenu> as a node,
 * so the menu itself — and its provider-less unit tests — stay hook-free.
 * Never frozen: PATCH accepts it on a started task too.
 * On a phone it is a plain group inside the card's action sheet.
 */
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight } from "lucide-react";

import { useUpdateTask } from "../../hooks/useExternalTasks";
import { useTaskStates } from "../../hooks/useTaskStates";
import { useWidthClass } from "../../hooks/useWidthClass";
import type { ExternalTask } from "../../lib/externalApi";
import { selectableTaskStates, taskStateHex } from "../../lib/taskStates";

const ITEM =
  "flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-[var(--color-text)] outline-none data-[highlighted]:bg-[var(--color-muted-bg)]";

export function TaskCardStateSubmenu({ task }: { task: Pick<ExternalTask, "taskId" | "taskStateId"> }) {
  const { data: states } = useTaskStates();
  const update = useUpdateTask();
  const options = selectableTaskStates(states);
  const set = (id: string) => update.mutate({ taskId: task.taskId, patch: { taskStateId: id } });
  const compact = useWidthClass() === "compact";

  if (compact) {
    return (
      <div role="group" aria-label="Task state">
        <div className="sw-action-heading">Task state</div>
        {[{ id: "", label: "— none —", color: undefined }, ...options].map((s) => (
          <Dialog.Close asChild key={s.id || "none"}>
            <button
              type="button"
              className="sw-action"
              aria-pressed={(task.taskStateId ?? "") === s.id}
              onClick={() => set(s.id)}
              data-testid={`task-card-taskstate-${s.id || "none"}-${task.taskId}`}
            >
              <span className="flex h-3 w-3 items-center">{(task.taskStateId ?? "") === s.id && <Check size={14} />}</span>
              {s.color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: taskStateHex(s.color) }} aria-hidden />}
              <span>{s.label}</span>
            </button>
          </Dialog.Close>
        ))}
      </div>
    );
  }

  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger
        onClick={(ev) => ev.stopPropagation()}
        className={`${ITEM} justify-between data-[state=open]:bg-[var(--color-muted-bg)]`}
        data-testid={`task-card-taskstate-trigger-${task.taskId}`}
      >
        <span>Task state…</span>
        <ChevronRight size={14} aria-hidden="true" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          sideOffset={2}
          className="task-card-menu z-50 min-w-[160px] rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 text-sm shadow-[var(--shadow-card)]"
        >
          <DropdownMenu.Item
            onClick={(ev) => ev.stopPropagation()}
            onSelect={() => set("")}
            className={ITEM}
            data-testid={`task-card-taskstate-none-${task.taskId}`}
          >
            <span className="flex h-3 w-3 items-center">{!task.taskStateId && <Check size={12} />}</span>
            <span>— none —</span>
          </DropdownMenu.Item>
          {options.map((s) => (
            <DropdownMenu.Item
              key={s.id}
              onClick={(ev) => ev.stopPropagation()}
              onSelect={() => set(s.id)}
              className={ITEM}
              data-testid={`task-card-taskstate-${s.id}-${task.taskId}`}
            >
              <span className="flex h-3 w-3 items-center">{task.taskStateId === s.id && <Check size={12} />}</span>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: taskStateHex(s.color) }} aria-hidden />
              <span>{s.label}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}
