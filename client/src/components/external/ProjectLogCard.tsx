/*
 * ProjectLogCard — a project rendered as a Ship's-Log PREVIEW card (A15,
 * FR-01.59). Replaces the old Projects table row. The log is the star:
 *
 *   .lc-top   dot · name · (grade pill | "Grade it")
 *   .lc-path  mono, truncated, full path in title=
 *   body      GRADED (A02 has runs) → sparkline + stats + last-proof quote
 *             UNGRADED               → the honest ".lc-empty" sentence
 *   .lc-foot  gear · trash · task count · "Open log ›"
 *
 * Data provenance (spec AC2/AC3): the body model is derived by
 * buildProjectLogModel() from A02's `RunsResponse` (passed in by the page so
 * the gallery fetches once and can sort graded-first) + the compliance score.
 * Nothing is fabricated — an ungraded project shows a sentence, never a chart.
 *
 * "Open log" routes through the single openProjectLog() seam — A16 re-pointed
 * it at the real Ship's-Log home (/projects/:id/log). "Grade it" navigates to
 * the existing read-only Grade door (/wizard/grade) — a REAL surface, no Claude
 * spawn (rule 1), no hardcoded slash-command (DO-NOT #11).
 */

import { useNavigate } from "react-router-dom";
import { ChevronRight, Folder, Settings as SettingsIcon, Target, Trash2 } from "lucide-react";

import { useProjectFilter } from "../../hooks/useProjectFilter";
import { useProjectCompliance } from "../../hooks/useProjectCompliance";
import { buildProjectLogModel } from "../../lib/projectLogStats";
import { openProjectLog, projectLogHref } from "../../lib/projectNav";
import { useStandaloneView } from "../../lib/standaloneView";
import type { RunsResponse } from "../../lib/runDataApi";
import type { Project } from "../../types";
import { ComplianceGradeBadge } from "../compliance/ComplianceGradeBadge";
import { ProjectLogCardBody } from "./ProjectLogCardBody";

export interface ProjectLogCardProps {
  project: Project;
  /** A02 run bundle for this project (page-fetched via useQueries). */
  runs: RunsResponse | undefined;
  /** true once the A02 read has DEFINITIVELY resolved (isSuccess). */
  runsResolved: boolean;
  /** true when the A02 read failed — render "unavailable", never "no runs". */
  runsError: boolean;
  taskCount: number;
  /** Resolved dot colour (getProjectColor(...).hsl). */
  color: string;
  onOpenSettings: (project: Project) => void;
  onDelete: (
    e: React.MouseEvent,
    projectId: string,
    projectName: string,
  ) => void;
}

export function ProjectLogCard({
  project,
  runs,
  runsResolved,
  runsError,
  taskCount,
  color,
  onOpenSettings,
  onDelete,
}: ProjectLogCardProps) {
  const navigate = useNavigate();
  const { setActiveProjectId } = useProjectFilter();
  const { data: compliance, isPending: compliancePending } =
    useProjectCompliance(project.synthesized ? null : project.id);
  const hasGrade = compliance?.status === "ok";
  // Compliance settled to a non-ok state → offer "Grade it"; never flash it
  // while the read is still in flight (a synthesized row has no read at all).
  const complianceSettled = project.synthesized || !compliancePending;
  const sw = project.settings?.shipwrightVersion === "2.0";
  const model = buildProjectLogModel(runs, hasGrade ? compliance.score : null, sw);
  // The run read is "known" (a definitive answer exists) when it resolved OR
  // the project is synthesized (which has no logbook by construction).
  const runsKnown = project.synthesized || runsResolved;

  const standaloneView = useStandaloneView();

  function openLog() {
    if (project.synthesized) return;
    openProjectLog(project.id, { setActiveProjectId, navigate });
  }

  const countLabel =
    taskCount > 0 ? `${taskCount} task${taskCount === 1 ? "" : "s"}` : "no tasks";

  return (
    <div
      className="card log-card glass-card"
      data-testid={`projects-card-${project.id}`}
      data-density-row
      // A stretched link (FR-01.38): the name below is the link and covers the card, so the card holds buttons
      // without being a link. This handler serves only a click that reaches the card without the link.
      onClick={(e) => {
        if (!e.defaultPrevented && !(e.target as Element).closest("a[href]")) openLog(); // a modified click on the link is the browser's
      }}
      style={{ cursor: project.synthesized ? "default" : "pointer" }}
    >
      <div className="lc-top">
        <span className="dot" aria-hidden="true" style={{ background: color }} />
        {(() => {
          const name = (
            <>
              {project.name}
              {project.synthesized && <span className="lc-synth"> (synthesized)</span>}
              {project.shared && (
                <span className="lc-synth" title="Web UI data is kept in this repository"> (shared)</span>
              )}
            </>
          );
          return project.synthesized ? (
            <span className="lc-name" title={project.name}>{name}</span>
          ) : (
            <a
              className="lc-name lc-name-link no-touch-halo"
              href={projectLogHref(project.id)}
              data-nav-item
              data-testid={`projects-link-${project.id}`}
              title={project.name}
              onClick={(e) => {
                if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault(); // the single navigation seam sets the project filter first
                openLog();
              }}
            >
              {name}
            </a>
          );
        })()}
        <span className="grow" />
        {project.synthesized ? null : hasGrade ? (
          <ComplianceGradeBadge projectId={project.id} />
        ) : complianceSettled && !standaloneView && project.settings?.shipwrightVersion !== "2.0" ? (
          <button
            type="button"
            className="lc-gradeit"
            data-testid={`projects-gradeit-${project.id}`}
            title="Grade this project — opens the read-only Grade tool"
            onClick={(e) => {
              e.stopPropagation();
              navigate("/wizard/grade");
            }}
          >
            <Target size={14} aria-hidden="true" /> Grade it
          </button>
        ) : null}
      </div>

      <div className="lc-path" title={project.path || "(synthesized)"}>
        <Folder size={16} aria-hidden="true" />
        <span>{project.path || "—"}</span>
      </div>

      <ProjectLogCardBody
        sw={sw}
        projectId={project.id}
        model={model}
        runsError={runsError && !project.synthesized}
        runsKnown={runsKnown}
        taskCount={taskCount}
      />

      <div className="lc-foot">
        {!project.synthesized && (
          <>
            <button
              type="button"
              className="lc-icon-btn"
              data-testid={`projects-settings-${project.id}`}
              aria-label="Project settings"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSettings(project);
              }}
            >
              <SettingsIcon size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="lc-icon-btn danger"
              data-testid={`projects-delete-${project.id}`}
              aria-label="Remove project"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(e, project.id, project.name);
              }}
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          </>
        )}
        <span className="grow" />
        <span
          className="lc-count"
          data-testid={`projects-card-${project.id}-tasks`}
        >
          {countLabel}
        </span>
        {!project.synthesized && (
          <button
            type="button"
            className="lc-open"
            data-testid={`projects-open-${project.id}`}
            onClick={(e) => {
              e.stopPropagation();
              openLog();
            }}
          >
            <span>{standaloneView ? "Open board" : "Open log"}</span> <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
