/*
 * Projects — the registered projects rendered as a Ship's-Log GALLERY (A15,
 * FR-01.59). Replaces the six-column table (iterate 3.7e-b3) with a grid of
 * <ProjectLogCard>s: each project is a preview of its own logbook, and the log
 * is the star. Graded projects (a real logbook — A02 returns runs) lead; a
 * board of many mixed projects never becomes a wall of empty cards.
 *
 * The page owns: the title bar (count + Create), the teaching empty state, the
 * per-project task-count join, the wizard + settings dialog, and the remove
 * dialog (which names the task cascade). It fans out one A02 run query per project via
 * `useQueries` so cards fetch once and the gallery can sort graded-first.
 *
 * Load-bearing testids preserved: projects-page, projects-create-button,
 * projects-empty(-sentence), projects-header-count, projects-settings-<id>,
 * projects-delete-<id>, aria-label="Project settings". The old table testids
 * (projects-table / projects-row-<id> / projects-cell-<id>-*) are REPLACED by
 * projects-gallery / projects-card-<id> / projects-card-<id>-{tasks,stats,empty}.
 *
 * DO-NOT #12 (never write run_config), rule 1 (never spawn Claude), rule 23
 * (never touch state/boardColumn): this page is a pure read-only observer.
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { Plus, FolderOpen } from "lucide-react";

import { useProjects } from "../hooks/useProjects";
import { useWidthClass } from "../hooks/useWidthClass";
import { useExternalTasks } from "../hooks/useExternalTasks";
import { projectRunsQueryOptions } from "../hooks/useRunData";
import { ProjectWizard } from "../components/wizard/ProjectWizard";
import { ProjectSettingsDialog } from "../components/wizard/ProjectSettingsDialog";
import { RemoveProjectDialog } from "../components/external/RemoveProjectDialog";
import { PageHead } from "../components/common/PageHead";
import { DensityToggle } from "../components/command/DensityToggle";
import { ProjectLogCard } from "../components/external/ProjectLogCard";
import { ListLoadErrorState } from "../components/common/ListLoadErrorState";
import { getProjectColor } from "../lib/projectColor";
import type { RunsResponse } from "../lib/runDataApi";
import type { Project } from "../types";
import "../styles/projects-gallery.css";

export default function ProjectsPage() {
  const { data: projects = [], isLoading, isError: projectsError, refetch: refetchProjects } = useProjects();
  const { data: tasks = [] } = useExternalTasks({ projectId: null });
  const [showWizard, setShowWizard] = useState(false);
  const [settingsFor, setSettingsFor] = useState<Project | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const compact = useWidthClass() === "compact";
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Register-a-project-manually deep-link (iterate-2026-07-23-intent-launcher-
  // front-door): every "Register a project manually…" affordance across the app
  // routes here with ?new=1, which opens the ONE expert ProjectWizard. The param
  // is cleared on close so a back-nav does not re-open it.
  const wantsNew = searchParams.get("new") === "1";
  useEffect(() => {
    if (wantsNew) setShowWizard(true);
  }, [wantsNew]);
  function handleWizardOpenChange(open: boolean) {
    setShowWizard(open);
    if (!open && wantsNew) {
      const next = new URLSearchParams(searchParams);
      next.delete("new");
      setSearchParams(next, { replace: true });
    }
  }

  // One A02 run bundle per project (synthesized rows disabled). useQueries is
  // built for a dynamic-length fan-out; the shared options builder keeps the
  // cache key identical to useProjectRuns so cards never double-fetch.
  const runQueries = useQueries({
    queries: projects.map((p) =>
      projectRunsQueryOptions(p.synthesized ? null : p.id),
    ),
  });
  const runsByProject = useMemo(() => {
    const m = new Map<
      string,
      { data: RunsResponse | undefined; resolved: boolean; error: boolean }
    >();
    projects.forEach((p, i) => {
      const q = runQueries[i];
      m.set(p.id, {
        data: q?.data,
        resolved: q?.isSuccess ?? false,
        error: q?.isError ?? false,
      });
    });
    return m;
  }, [projects, runQueries]);

  // Per-project task count. Memoized so re-renders don't rehash on every card.
  const taskCountByProject = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) {
      const pid = t.projectId ?? "unassigned";
      m.set(pid, (m.get(pid) ?? 0) + 1);
    }
    return m;
  }, [tasks]);

  // Graded-first: a project with a real logbook (runCount > 0) leads. Stable —
  // registry order is preserved within each group (decorate-sort-undecorate).
  const ordered = useMemo(() => {
    const graded = (p: Project) =>
      (runsByProject.get(p.id)?.data?.runCount ?? 0) > 0 ? 1 : 0;
    return projects
      .map((p, i) => ({ p, i }))
      .sort((a, b) => graded(b.p) - graded(a.p) || a.i - b.i)
      .map((x) => x.p);
  }, [projects, runsByProject]);

  function handleDelete(e: React.MouseEvent, projectId: string, projectName: string) {
    e.stopPropagation();
    setRemoving({ id: projectId, name: projectName });
  }

  return (
    <div
      className="flex h-full flex-col"
      style={{ background: "var(--color-bg)" }}
      data-testid="projects-page"
    >
      <PageHead
        title="Projects"
        small={
          projects.length > 0 ? (
            <span data-testid="projects-header-count" className={compact ? "sr-only" : undefined}>
              ({projects.length} total)
            </span>
          ) : undefined
        }
        testId="projects-header"
        actionsClassName="chrome-dark-controls"
        actions={
          <>
            <DensityToggle className={compact ? "pointer-coarse:w-11" : undefined} />
            <button
              type="button"
              className={compact ? "btn-primary btn-primary--icon-only" : "btn-primary"}
              onClick={() => navigate("/wizard")}
              data-testid="projects-create-button"
              aria-label={compact ? "Create Project" : undefined}
            >
              <Plus size={compact ? 20 : 16} aria-hidden="true" /> {compact ? null : "Create Project"}
            </button>
          </>
        }
      />

      <div className="flex flex-1 flex-col overflow-y-auto [&>*]:shrink-0">
        <div className={compact ? "board-stone projects-ground" : "contents"}>
          <div className="page-container projects-container w-full">
            {isLoading ? (
              <div className="log-gallery">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="animate-pulse"
                    style={{
                      height: "168px",
                      background: "var(--color-muted-bg)",
                      borderRadius: "16px",
                    }}
                  />
                ))}
              </div>
            ) : projectsError ? (
              // FR-01.01 triage trg-0f040744 finding 1 — a failed load is not
              // the same claim as "you have zero projects".
              <ListLoadErrorState
                testId="projects-load-error"
                label="projects"
                onRetry={() => void refetchProjects()}
              />
            ) : projects.length === 0 ? (
              // The page sits on the photo backdrop: bare dark text over sky/sails
              // was unreadable. A dark glass panel + the .on-photo flipped
              // (light) tokens give it a reading ground.
              <div
                className="glass-d flex flex-col items-center text-center"
                style={{
                  padding: "40px 32px",
                  margin: "64px auto",
                  maxWidth: 520,
                  borderRadius: 16,
                  color: "var(--muted)",
                }}
                data-testid="projects-empty"
              >
                <FolderOpen size={48} className="mb-3 opacity-60" />
                <p className="text-lg" style={{ color: "var(--ink)" }}>
                  No projects yet
                </p>
                {/* A07 teaching empty state — one sentence + exactly one action. */}
                <p className="text-sm mb-4" data-testid="projects-empty-sentence">
                  Each project&rsquo;s logbook — the accumulated proof between runs.
                </p>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => navigate("/wizard")}
                >
                  <Plus size={16} /> Create Project
                </button>
              </div>
            ) : (
              <div className="log-gallery density-surface" data-testid="projects-gallery">
                {ordered.map((project) => {
                  const rq = runsByProject.get(project.id);
                  return (
                    <ProjectLogCard
                      key={project.id}
                      project={project}
                      runs={rq?.data}
                      runsResolved={rq?.resolved ?? false}
                      runsError={rq?.error ?? false}
                      taskCount={taskCountByProject.get(project.id) ?? 0}
                      color={
                        getProjectColor(project.id, project.settings?.color).hsl
                      }
                      onOpenSettings={setSettingsFor}
                      onDelete={handleDelete}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <ProjectWizard open={showWizard} onOpenChange={handleWizardOpenChange} />
      <RemoveProjectDialog
        project={removing}
        taskCount={removing ? (taskCountByProject.get(removing.id) ?? 0) : 0}
        onClose={() => setRemoving(null)}
      />
      <ProjectSettingsDialog
        project={settingsFor}
        open={settingsFor !== null}
        onOpenChange={(open) => {
          if (!open) setSettingsFor(null);
        }}
      />
    </div>
  );
}
