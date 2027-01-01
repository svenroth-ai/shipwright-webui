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

import { PageHead } from "../components/common/PageHead";
import { useProjects } from "../hooks/useProjects";
import { SwRefreshingLine } from "../components/common/SwRefreshingLine";
import { useProjectFilter } from "../hooks/useProjectFilter";
import { useProjectRuns } from "../hooks/useRunData";
import { useTabletTools, useWidthClass } from "../hooks/useWidthClass";
import { useIntentReport } from "../hooks/useIntentReport";
import { CaptainsDrawer } from "../components/shipslog/CaptainsDrawer";
import { ScopedIteratePromptbox } from "../components/shipslog/ScopedIteratePromptbox";
import { ShipsLogHeadActions } from "../components/shipslog/ShipsLogHeadActions";
import { GraduationCard } from "../components/shipslog/GraduationCard";
import { LogEntryList } from "../components/shipslog/LogEntryList";
import { ShipsLogDocumentsPanel } from "../components/shipslog/ShipsLogDocumentsPanel";
import { IntentReportDialog } from "../components/shipslog/IntentReportDialog";
import { ListLoadErrorState } from "../components/common/ListLoadErrorState";
import "../styles/ships-log.css";
import "../styles/ships-log-docs.css";
import "../styles/ships-log-layout.css";
import "../styles/ships-log-drawer.css";
import "../styles/ships-log-logbook.css";

const BACK = { to: "/projects", label: "Back to Projects" };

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
  const compact = useWidthClass() === "compact";
  const tabletTools = useTabletTools();
  // The header search filters the iterate specs; keyed by project like the intent view.
  const [search, setSearch] = useState({ projectId, query: "" });
  const query = search.projectId === projectId ? search.query : "";

  const project = projects.find((p) => p.id === projectId);

  const sw = project?.settings?.shipwrightVersion === "2.0";

  // The graduation baseline date = the project's FIRST recorded run (A02 returns
  // runs ts-desc, so the last row is the earliest). null → the card hides itself
  // (never a fabricated "Baseline set —").
  const baselineDate = useMemo(() => {
    // A 2.0 project was never adopted, so its first delivery is no baseline.
    if (sw || runsData?.status !== "ok" || runsData.runs.length === 0) return null;
    const dated = runsData.runs.filter((r) => r.ts).map((r) => r.ts as string);
    return dated.length ? dated.reduce((a, b) => (a < b ? a : b)) : null;
  }, [sw, runsData]);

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

  return (
    <div className="flex h-full flex-col" data-testid="ships-log-page">
      <PageHead
        testId="ships-log-header"
        back={BACK}
        singleRow={tabletTools}
        searchPlacement="start"
        title={
          <span className="sl-title">
            <span className="sl-title-name">{project?.name ?? "Project"}</span>
            {!compact && <span className="sl-title-pill">Ship&rsquo;s Log</span>}
          </span>
        }
        sub={compact ? undefined : "The logbook is this project's home — the accumulated proof between runs."}
        search={{
          value: query,
          onChange: (value) => setSearch({ projectId, query: value }),
          label: "Search iterate specs",
          placeholder: "Search iterate specs…",
          testId: "shipslog-iterate-search",
        }}
        actions={
          /* The guided Intent Wizard front door + the register-manually escape
             hatch also live on a project's home; the scoped-iterate promptbox
             below stays the primary in-body intent for THIS project. */
          <ShipsLogHeadActions compact={compact} onOpenBoard={openBoard} />
        }
      />

      <div className={`flex-1 overflow-hidden${compact ? " board-stone" : ""}`}>
        <div className="page-container sl-container h-full">
          {project && (
            <div className="ships-log sl-page h-full">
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
                <SwRefreshingLine projectId={project.id} documents />
                <CaptainsDrawer projectId={project.id} sw={sw} />
                <div className="sl-next">
                  <div className="sl-lead">Start the next change — a new iterate on this project</div>
                  <ScopedIteratePromptbox key={project.id} project={project} />
                </div>
                <GraduationCard projectId={project.id} date={baselineDate} />
                <LogEntryList sw={sw} projectId={project.id} intentReport={intentReport} onOpenIntent={() => setIntentOpen(true)} />
              </div>
              <ShipsLogDocumentsPanel projectId={project.id} query={query} onOpenIntent={() => setIntentOpen(true)} />
              {intentOpen ? <IntentReportDialog projectId={project.id} open onOpenChange={setIntentOpen} /> : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
