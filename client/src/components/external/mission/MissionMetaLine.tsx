/*
 * MissionMetaLine — the desktop meta sub-line of Mission Control's top row
 * (extracted from MissionTopRow to hold both under their footprint caps, A13).
 *
 * The phase chip (server-persisted phase preferred over the title regex) + the
 * "Started … · last event …" line + the model label. Rendered ONLY on desktop
 * (MissionTopRow drops it on a phone for terminal headroom); everything here
 * stays reachable elsewhere (project via the chip, session metadata via ⋯).
 */

import type { ReactNode } from "react";

import type { ExternalTask } from "../../../lib/externalApi";
import { formatRelativeTime } from "../../../lib/formatTime";
import { TaskCardPhaseBadge } from "../TaskCardPhaseBadge";
import { isReadOnlyTask } from "../../../lib/swBoard";
import { resolveTaskPhase } from "../../../lib/phaseStyle";

interface Props {
  task: ExternalTask;
  startedAt: string;
  lastEventAt?: string;
  modelName?: string | null;
  /** Rendered last, on the same wrapping row (the task description toggle). */
  trailing?: ReactNode;
}

export function MissionMetaLine({ task, startedAt, lastEventAt, modelName, trailing }: Props) {
  const phase = isReadOnlyTask(task) ? null : resolveTaskPhase(task); // no badge for it, so no divider either

  return (
    <div
      className="flex flex-wrap items-center gap-2.5 font-mono text-[12px] text-[var(--color-muted,#6b7280)]"
      data-testid="task-detail-subline"
    >
      {phase && (
        <>
          <TaskCardPhaseBadge task={task} testId="task-detail-phase" />
          <span aria-hidden="true" className="inline-block h-[10px] w-px bg-[var(--color-border,#e0dbd4)]" />
        </>
      )}
      {startedAt && (
        <span>
          Started {formatRelativeTime(startedAt)}
          {lastEventAt ? ` · last event ${formatRelativeTime(lastEventAt)}` : ""}
        </span>
      )}
      {modelName && (
        <>
          <span aria-hidden="true" className="inline-block h-[10px] w-px bg-[var(--color-border,#e0dbd4)]" />
          <span className="font-mono text-[12px]">{modelName}</span>
        </>
      )}
      {trailing}
    </div>
  );
}
