/*
 * ShipsLogPage — a project's HOME is its logbook (A16, FR-01.60). Route
 * `/projects/:projectId/log`, the destination A15's `openProjectLog()` seam
 * points at. Four parts, all read-only observers of A01/A02 + compliance:
 *
 *   1. the Captain's Drawer  — the control grade strip (CaptainsDrawer)
 *   2. the scoped-iterate promptbox + graduation card
 *   3. the logbook           — one entry per run (LogEntryList)
 *
 * Architecture fences: the WebUI never spawns Claude (rule 1 — the promptbox Go
 * is a CTA), never writes run_config / run_loop_state (DO-NOT #12), never writes
 * Claude's JSONL (DO-NOT #1). Everything here reads.
 */

import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, LayoutGrid, Plus } from "lucide-react";

import { PageHead } from "../components/common/PageHead";
import { useProjects } from "../hooks/useProjects";
import { useProjectFilter } from "../hooks/useProjectFilter";
import { useProjectRuns } from "../hooks/useRunData";
import { useIntentReport } from "../hooks/useIntentReport";
import { getProjectColor } from "../lib/projectColor";
import { CaptainsDrawer } from "../components/shipslog/CaptainsDrawer";
import { ScopedIteratePromptbox } from "../components/shipslog/ScopedIteratePromptbox";
import {
  GuidedWizardSection,
  RegisterManuallyMenuItem,
} from "../components/external/CreateMenuIntentItems";
import { SURFACE_CLS } from "../components/external/ProjectCreateCascade";
import { GraduationCard } from "../components/shipslog/GraduationCard";
import { LogEntryList } from "../components/shipslog/LogEntryList";
import { ShipsLogDocumentsPanel } from "../components/shipslog/ShipsLogDocumentsPanel";
import { IntentReportDialog } from "../components/shipslog/IntentReportDialog";
import { ListLoadErrorState } from "../components/common/ListLoadErrorState";
import "../styles/ships-log.css";
import "../styles/ships-log-docs.css";

export default function ShipsLogPage() {
  const { projectId = "" } = useParams();
  const navigate = useNavigate();
  const { setActiveProjectId } = useProjectFilter();
  const { data: projects = [], isLoading, isError: projectsError, refetch: refetchProjects } = useProjects();
  const { data: runsData } = useProjectRuns(projectId);
  // Intent pyramid U9a: the intent view opens from the Documents panel and from the log entries' labels.
  const { data: intentData } = useIntentReport(projectId);
  // Keyed by project: switching project while the view is open never shows the other project's report.
  const [intentOpenFor, setIntentOpenFor] = useState<string | null>(null);
  const intentOpen = intentOpenFor === projectId;
  const setIntentOpen = (open: boolean) => setIntentOpenFor(open ? projectId : null);
  const intentReport = intentData?.status === "ok" ? intentData.report : null;

  const project = projects.find((p) => p.id === projectId);

  // The graduation baseline date = the project's FIRST recorded run (A02 returns
  // runs ts-desc, so the last row is the earliest). null → the card hides itself
  // (never a fabricated "Baseline set —").
  const baselineDate = useMemo(() => {
    if (runsData?.status !== "ok" || runsData.runs.length === 0) return null;
    const dated = runsData.runs.filter((r) => r.ts).map((r) => r.ts as string);
    return dated.length ? dated.reduce((a, b) => (a < b ? a : b)) : null;
  }, [runsData]);

  function openBoard() {
    setActiveProjectId(projectId);
    navigate(`/?projectId=${encodeURIComponent(projectId)}`);
  }

  // FR-01.01 triage trg-0f040744 finding 1 — a failed projects fetch must
  // never be reported as "this project is not registered" (a different,
  // false claim). Checked BEFORE the not-found branch below: both share the
  // same "no project resolved" precondition, but only one is actually true.
  if (!isLoading && projectsError) {
    return (
      <div className="flex h-full flex-col" data-testid="ships-log-page">
        <PageHead title="Ship's Log" testId="ships-log-header" />
        <div className="flex-1 overflow-y-auto">
          <ListLoadErrorState
            testId="ships-log-load-error"
            label="projects"
            onRetry={() => void refetchProjects()}
          />
        </div>
      </div>
    );
  }

  if (!isLoading && !project) {
    return (
      <div className="flex h-full flex-col" data-testid="ships-log-page">
        <PageHead title="Ship's Log" sub="Project not found" testId="ships-log-header" />
        <div className="flex-1 overflow-y-auto">
          <div className="page-container" style={{ paddingTop: 24 }}>
            <p style={{ color: "var(--color-muted)" }}>
              This project is not registered.{" "}
              <button type="button" className="underline" onClick={() => navigate("/projects")}>
                Back to projects
              </button>
            </p>
          </div>
        </div>
      </div>
    );
  }

  const color = project ? getProjectColor(project.id, project.settings?.color).hsl : "#8a8578";

  return (
    <div className="flex h-full flex-col" data-testid="ships-log-page">
      <PageHead
        testId="ships-log-header"
        title={
          <span className="inline-flex items-center gap-2">
            <span
              aria-hidden="true"
              style={{ width: 12, height: 12, borderRadius: "50%", background: color, display: "inline-block" }}
            />
            {project?.name ?? "Project"}
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                padding: "2px 9px",
                borderRadius: 999,
                background: "var(--color-muted-bg)",
                color: "var(--color-muted)",
              }}
            >
              Ship&rsquo;s Log
            </span>
          </span>
        }
        sub="The logbook is this project's home — the accumulated proof between runs."
        actions={
          <>
            {/* The guided Intent Wizard front door + the register-manually escape
                hatch also live on a project's home (iterate-2026-07-23-intent-
                launcher-front-door). The scoped-iterate promptbox below stays the
                primary in-body intent for THIS project. */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-testid="shipslog-create-trigger"
                  aria-label="New — start something"
                  className="btn-primary shadow-sm"
                >
                  <Plus size={16} /> New <ChevronDown size={12} />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  data-testid="shipslog-create-content"
                  className={`${SURFACE_CLS} min-w-[240px]`}
                >
                  <GuidedWizardSection />
                  <RegisterManuallyMenuItem />
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <button
              type="button"
              data-testid="ships-log-open-board"
              onClick={openBoard}
              className="btn-primary"
            >
              <LayoutGrid size={16} /> Open board
            </button>
          </>
        }
      />

      <div className="flex-1 overflow-hidden">
        <div className="page-container h-full" style={{ paddingTop: 24, paddingBottom: 32 }}>
          {project && (
            <div className="ships-log h-full">
              {/* iterate-2026-09-06-tablet-ipad-ux-pass (CLAUDE.md rule 27):
                  the log column owns its OWN bounded scroll instead of
                  handing scrolling up to the page — that is what let the
                  Documents column (own overflow, see ships-log-docs.css)
                  scroll independently of it, side by side on wide screens
                  and stacked on narrow ones (see the ships-log.css media
                  query). Previously this div had no overflow of its own,
                  the page wrapper above scrolled everything as one unit,
                  and the Documents column faked independence with
                  `position: sticky` — which only decoupled the two on
                  wide screens and stopped decoupling them below 900px.
                  `flex-1` here is a no-op (`.ships-log` is a CSS Grid
                  container, not flex — real sizing comes from Grid's stretch
                  + ships-log.css); it stays so shell-scroll-invariant.test.ts's
                  `flex-1`+`overflow-y-*` Diagnostics-pattern check keeps
                  recognising this as a registered scroll owner (code-reviewer
                  LOW, this iterate). */}
              <div className="sl-main flex-1 overflow-y-auto min-h-0">
                <CaptainsDrawer projectId={project.id} />
                <div className="sl-lead">Start the next change — a new iterate on this project</div>
                <ScopedIteratePromptbox project={project} />
                <GraduationCard projectId={project.id} date={baselineDate} />
                <LogEntryList projectId={project.id} intentReport={intentReport} onOpenIntent={() => setIntentOpen(true)} />
              </div>
              <ShipsLogDocumentsPanel projectId={project.id} onOpenIntent={() => setIntentOpen(true)} />
              {intentOpen ? <IntentReportDialog projectId={project.id} open onOpenChange={setIntentOpen} /> : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
