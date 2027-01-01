/*
 * LogEntryList — the Ship's-Log logbook sheet (A16, FR-01.60). One row per run
 * from A02 (`useProjectRuns`), each an entry into its Mission.
 *
 * Provenance honesty (spec AC3/AC6):
 *   - Rows are `reader` data from A02 — NEVER the prototype's demo literals
 *     (`209 runs`, the three hardcoded green gate dots). An empty/unreadable
 *     event log renders the honest empty sheet, never fabricated rows.
 *   - THE JOIN IS THE RISK: a run maps to a task by `runId == task.runId`. A run
 *     with NO joined task is rendered NON-clickable (a <div>, no navigate) — it
 *     is never a dead router push into a 404.
 *   - Gate dots appear ONLY when A02 actually reports gate outcomes for a run
 *     (`run.gates != null`); no outcomes → no dots. The lamps are DERIVED
 *     (`gates.derived: true`), shown as such by tone, never as a producer verdict.
 *
 * Non-Shipwright projects (Sven 2026-07-17): the log works for projects that run
 * custom actions and never emit a Shipwright event log (e.g. Content Marketing).
 * Precedence: has runs → the logbook · no runs but has sessions → the recent
 * sessions list · nothing at all → the grade/adopt nudge. Sessions are the
 * project's tasks (real observer data), never fabricated.
 */

import { Fragment, useMemo } from "react";
import { useNavigate } from "react-router-dom";

import { useProjectRuns } from "../../hooks/useRunData";
import { useExternalTasks } from "../../hooks/useExternalTasks";
import type { IntentReport } from "../../lib/intentReportApi";
import { intentLabelsForRun } from "../../lib/intentLabels";
import type { ExternalTask } from "../../lib/externalApi";
import { buildTaskMissionDeepLink } from "../../lib/taskDeepLink";
import { LogEntry, SessionEntry, sessionTs } from "./LogEntryRows";
import { Skeleton } from "../common/Skeleton";

export function LogEntryList({
  projectId,
  intentReport,
  onOpenIntent,
  sw,
}: {
  projectId: string;
  /** A Shipwright 2.0 project: nothing to grade or adopt. */
  sw?: boolean;
  /** The project's intent report, when it has one (intent pyramid U9a): entries then show the CAPs and SCNs they touched. */
  intentReport?: IntentReport | null;
  /** Opens the intent view; the labels link to it. */
  onOpenIntent?: () => void;
}) {
  const navigate = useNavigate();
  const { data: runsData, isLoading } = useProjectRuns(projectId);
  const { data: tasks = [] } = useExternalTasks({ projectId });

  // The run→task join (AC3). Keyed by `task.runId == adr_id == run.runId`.
  const taskByRunId = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of tasks) if (t.runId) m.set(t.runId, t.taskId);
    return m;
  }, [tasks]);

  const runs = runsData?.status === "ok" ? runsData.runs : [];
  const hasRuns = runs.length > 0;
  // A 2.0 project whose first status read has not ended: not known yet, so neither "no runs" nor sessions.
  const pending = Boolean(sw && (isLoading || runsData?.swPending));

  // No Shipwright runs but the project has sessions → list the recent sessions
  // (ISO ts sort lexically = chronologically; most-recent first, capped at 12).
  const sessions = useMemo(() => {
    if (hasRuns || pending) return [] as ExternalTask[];
    return [...tasks]
      .sort((a, b) => (sessionTs(b) ?? "").localeCompare(sessionTs(a) ?? ""))
      .slice(0, 12);
  }, [hasRuns, pending, tasks]);

  if (!hasRuns && sessions.length > 0) {
    return (
      <div className="sheet sl-logbook" data-testid="shipslog-sessions">
        <div className="sheet-h">
          <h2 className="heading">Recent sessions</h2>
          <span className="caption">every session on this project</span>
        </div>
        <div className="sheet-body">
          {sessions.map((t, i) => (
            <SessionEntry
              key={t.taskId}
              index={i}
              task={t}
              onOpen={() => navigate(buildTaskMissionDeepLink(t.taskId))}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="sheet sl-logbook" data-testid="shipslog-logbook">
      <div className="sheet-h">
        <h2 className="heading">The logbook</h2>
        <span className="caption">every run is an entry</span>
        <span className="grow" />
        <span className="caption sl-gates-legend">gates: review · tests · security</span>
      </div>
      <div className="sheet-body">
        {pending ? (
          <Skeleton kind="line" testId="shipslog-logbook-loading" />
        ) : !hasRuns ? (
          <div className="sl-empty" data-testid="shipslog-logbook-empty">
            {sw ? "No runs yet." : "No runs yet. Grade or adopt it to open the logbook."}
          </div>
        ) : (
          runs.map((run, i) => {
            // Every 2.0 change has a task page, named by its id (no stored task).
            const taskId = sw ? `sw:${projectId}:${run.runId}` : taskByRunId.get(run.runId);
            const labels = intentLabelsForRun(intentReport, run.affectedFrs ?? []);
            return (
              <Fragment key={run.runId}>
                <LogEntry
                  index={i}
                  run={run}
                  onOpen={taskId ? () => navigate(buildTaskMissionDeepLink(taskId)) : undefined}
                />
                {(labels.caps.length > 0 || labels.scns.length > 0) && onOpenIntent ? (
                  <button
                    type="button"
                    className="le-intent"
                    data-testid={`shipslog-intent-labels-${run.runId}`}
                    title="Open the intent view (labels follow the current intent report)"
                    aria-label={`Touches ${[...labels.caps, ...labels.scns].join(", ")}: open the intent view`}
                    onClick={onOpenIntent}
                  >
                    {[...labels.caps, ...labels.scns].join(" · ")}
                  </button>
                ) : null}
              </Fragment>
            );
          })
        )}
      </div>
    </div>
  );
}
