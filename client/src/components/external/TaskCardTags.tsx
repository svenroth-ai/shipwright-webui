/*
 * TaskCardTags — the free tags of a task as small chips on its board card.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * Shows at most MAX_VISIBLE chips, then "+N" (the full list is in `title` and
 * in the Edit dialog). Machine-owned lead tags (`lead:` …) are NOT shown here —
 * the lead expander already presents them. Renders nothing for a tag-less task.
 */
import type { ExternalTask } from "../../lib/externalApi";
import { isLeadTag } from "../../lib/boardFilterModel";

export const MAX_VISIBLE_TAGS = 3;

export function TaskCardTags({ task }: { task: ExternalTask }) {
  const tags = (task.tags ?? []).filter((t) => !isLeadTag(t));
  if (tags.length === 0) return null;
  const shown = tags.slice(0, MAX_VISIBLE_TAGS);
  const more = tags.length - shown.length;
  return (
    <div
      className="mt-1.5 flex w-fit max-w-full flex-wrap items-center gap-1"
      data-testid={`task-card-tags-${task.taskId}`}
      title={tags.join(", ")}
    >
      {shown.map((t) => (
        <span
          key={t}
          className="task-card-tag max-w-[110px] truncate rounded bg-[var(--color-muted-bg)] px-1.5 py-px text-[12px] text-[var(--color-muted)]"
        >
          #{t}
        </span>
      ))}
      {more > 0 && <span className="text-[12px] text-[var(--color-muted)]">+{more}</span>}
    </div>
  );
}
