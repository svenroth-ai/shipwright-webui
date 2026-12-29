/*
 * ProjectFilterDropdown — shared primitive for the TaskBoard header and
 * Inbox header project filter.
 *
 * Iterate 3 remediation Phase A6 (2026-04-20). Scaffolded here; mounted
 * by Phase B1 (TaskBoardPage header) and Phase B4 (InboxPage header).
 * The existing per-page chip-bar implementations stay in place for now;
 * B1/B4 swap them out.
 *
 * Visual shape follows `webui/designs/screens/kanban-with-projects.html`:
 *
 *   ┌─────────────────────────────────────────┐
 *   │ ● shipwright-auth       8 tasks    ▾   │   ← 220px min-width, bordered
 *   └─────────────────────────────────────────┘
 *
 * On open:
 *   • All projects — N tasks
 *   • (synthesized unassigned row — muted)
 *   • shipwright-auth — 8 tasks   ✓  ← active
 *   • acme-vision — 2 tasks
 *   ─────────────────
 *   + New project…  (footer — navigates to /projects)
 *
 * State source (unless controlled via value/onChange): consumes the same `useProjectFilter()` context that
 * the existing chip-bar + sidebar list use (external-review O27: single
 * source of truth for active-project selection).
 *
 * Load-bearing testids (Playwright specs across iterate 3 depend on
 * predictable ids):
 *   project-filter-dropdown           — the button
 *   project-filter-dropdown-item-all  — "All projects" row
 *   project-filter-dropdown-item-<id> — per-project row (or `unassigned`)
 *   project-filter-dropdown-new       — footer link to /projects
 */

import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, Plus } from "lucide-react";

import { useProjects } from "../../hooks/useProjects";
import { useProjectFilter } from "../../hooks/useProjectFilter";
import { useWithSwCards } from "../../hooks/useSwCards";
import { useExternalTasks } from "../../hooks/useExternalTasks";
import { UNASSIGNED_PROJECT_ID } from "../../lib/projectIds";
import { getProjectColor } from "../../lib/projectColor";
import type { Project } from "../../types";
import { menuLayer } from "../../lib/menuLayer";

export interface ProjectFilterDropdownProps {
  /** Optional className forwarded to the root button (outer wrapper). */
  className?: string;
  /**
   * Fluid width — drops the 220px min-width floor so the trigger sizes to its
   * content (capped at 60vw + truncate), narrower than the bar rather than
   * full-width, when portaled into the phone top bar (iterate-2026-06-15 AC-1,
   * width refined in phone-header-polish #3).
   */
  fluid?: boolean;
  /**
   * Show the per-project task counts (trigger + rows). Default true — the Board
   * and Inbox want them; pages that list something else (Triage) pass false,
   * because a task count there is meaningless
   * (iterate-2026-11-09-triage-polish-r3).
   */
  showCounts?: boolean;
  /**
   * Controlled mode — the page owns the selection (Triage keeps its own, so
   * it neither follows nor changes the Board's project filter). Pass BOTH
   * `value` (null = All projects) and `onChange`; `value` alone is ignored; omit both to use the shared
   * `useProjectFilter()` store.
   */
  value?: string | null;
  onChange?: (id: string | null) => void;
}

export function ProjectFilterDropdown({
  className,
  fluid,
  showCounts = true,
  value,
  onChange,
}: ProjectFilterDropdownProps) {
  const navigate = useNavigate();
  const { data: projects = [] } = useProjects();
  const { data: stored, isLoading: tasksLoading } = useExternalTasks();
  const tasks = useWithSwCards(stored, showCounts);
  const shared = useProjectFilter();
  const controlled = onChange !== undefined;
  const activeProjectId = controlled ? (value ?? null) : shared.activeProjectId;
  const setActiveProjectId = controlled ? onChange : shared.setActiveProjectId;

  const countByProject = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) m.set(t.projectId, (m.get(t.projectId) ?? 0) + 1);
    return m;
  }, [tasks]);

  const active = useMemo<Project | null>(() => {
    if (activeProjectId === null) return null;
    return projects.find((p) => p.id === activeProjectId) ?? null;
  }, [activeProjectId, projects]);

  const triggerLabel = active?.name ?? "All projects";
  const triggerCount = active ? (countByProject.get(active.id) ?? 0) : tasks.length;
  // iterate 3.7g (Sven UAT): use the deterministic projectColor helper so the
  // dropdown dot matches every other project-color surface (TaskCard strip,
  // Inbox group header, Projects table). Previously this fell back to
  // --color-muted when `settings.color` was unset, which diverged from the
  // hash-derived color used elsewhere. Active "All Projects" (null) gets the
  // muted tint as a neutral marker.
  const triggerDotColor = active
    ? active.synthesized
      ? undefined
      : getProjectColor(active.id, active.settings?.color).hsl
    : "var(--color-muted)";

  // modal={false}: a modal Radix menu hides the page with aria-hidden (hideOthers) while its focusable controls
  // stay in the tab order, which axe reports as a serious aria-hidden-focus. The arrow keys then reach the list
  // navigation behind the menu; isTypingContext() (hooks/useKeyboardMap.ts) fences them.
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-testid="project-filter-dropdown"
          className={
            "sw-btn inline-flex h-9 items-center gap-2 rounded-[var(--radius-button)] pointer-coarse:h-[44px] " +
            // fluid (phone top bar): size to content, capped at 60vw + truncate
            // — narrower than the bar instead of full-width (phone-header-polish #3).
            (fluid ? "max-w-[60vw] min-w-0 " : "min-w-[220px] ") +
            "border-[1.5px] border-[var(--color-border)] bg-[var(--color-surface)] " +
            // Height is FIXED (h-9, 44px on touch) so the board toolbar's four
            // controls are exactly as tall as each other; the old py-2 sized this
            // one to its text (iterate-2026-10-10-triage-paint-toolbar-height).
            "px-3 " +
            "text-[13px] font-medium text-[var(--color-text)] " +
            "transition-colors hover:border-[var(--color-primary)] " +
            (className ?? "")
          }
        >
          {active?.synthesized ? (
            <span
              aria-hidden="true"
              className="h-[10px] w-[10px] shrink-0 rounded-full border border-[var(--color-border)]"
            />
          ) : (
            <span
              aria-hidden="true"
              className="h-[10px] w-[10px] shrink-0 rounded-full"
              style={{ background: triggerDotColor }}
            />
          )}
          <span className="flex-1 truncate text-left">{triggerLabel}</span>
          {/* fluid (phone top bar): drop the task-count suffix — the pill's
              width is what actually shrinks it, not a padding tweak
              (iterate-2026-08-13-mission-mobile-visual). */}
          {!fluid && showCounts && (
            <span className="text-[12px] font-normal text-[var(--color-muted)]">
              {tasksLoading ? "–" : triggerCount} {!tasksLoading && triggerCount === 1 ? "task" : "tasks"}
            </span>
          )}
          <ChevronDown
            size={14}
            className="shrink-0 text-[var(--color-muted)]"
            aria-hidden="true"
          />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal container={menuLayer()}>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className={
            "z-50 min-w-[260px] rounded-[var(--radius-button)] " +
            "border border-[var(--color-border)] bg-[var(--color-surface)] " +
            "p-1 shadow-[var(--shadow-card)]"
          }
        >
          <DropdownMenuRow
            label="All projects"
            active={activeProjectId === null}
            onSelect={() => setActiveProjectId(null)}
            count={showCounts && !tasksLoading ? tasks.length : undefined}
            testId="project-filter-dropdown-item-all"
          />
          {projects.length > 0 && (
            <DropdownMenu.Separator className="my-1 h-px bg-[var(--color-border)]" />
          )}
          {projects.map((p) => (
            <DropdownMenuRow
              key={p.id}
              label={p.name}
              active={activeProjectId === p.id}
              onSelect={() => setActiveProjectId(p.id)}
              count={showCounts && !tasksLoading ? (countByProject.get(p.id) ?? 0) : undefined}
              color={
                p.synthesized
                  ? undefined
                  : getProjectColor(p.id, p.settings?.color).hsl
              }
              synthesized={p.synthesized}
              testId={`project-filter-dropdown-item-${p.id === UNASSIGNED_PROJECT_ID ? "unassigned" : p.id}`}
            />
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-[var(--color-border)]" />
          <DropdownMenu.Item
            data-testid="project-filter-dropdown-new"
            onSelect={() => navigate("/projects")}
            className={
              "flex cursor-pointer items-center gap-2 rounded-[var(--radius-button)] " +
              "px-2 py-1.5 text-[13px] font-medium text-[var(--color-primary)] outline-none " +
              "focus:bg-[var(--color-muted-bg)] hover:bg-[var(--color-muted-bg)]"
            }
          >
            <Plus size={14} aria-hidden="true" />
            <span>New project…</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

interface DropdownMenuRowProps {
  label: string;
  active: boolean;
  onSelect: () => void;
  count?: number;
  color?: string;
  synthesized?: boolean;
  testId: string;
}

function DropdownMenuRow({
  label,
  active,
  onSelect,
  count,
  color,
  synthesized,
  testId,
}: DropdownMenuRowProps) {
  return (
    <DropdownMenu.Item
      data-testid={testId}
      data-active={active ? "true" : undefined}
      onSelect={onSelect}
      className={
        "group flex cursor-pointer items-center gap-2 rounded-[var(--radius-button)] " +
        "px-2 py-1.5 text-[13px] outline-none " +
        "focus:bg-[var(--color-muted-bg)] hover:bg-[var(--color-muted-bg)] " +
        (synthesized ? "italic text-[var(--color-muted)] group-data-[highlighted]:text-[var(--color-text)] " : "text-[var(--color-text)] ")
      }
    >
      {synthesized ? (
        <span
          aria-hidden="true"
          className="h-[10px] w-[10px] shrink-0 rounded-full border border-[var(--color-border)]"
        />
      ) : (
        <span
          aria-hidden="true"
          className="h-[10px] w-[10px] shrink-0 rounded-full"
          style={{ background: color ?? "var(--color-muted)" }}
        />
      )}
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined && (
        <span className="text-[12px] font-normal text-[var(--color-muted)] group-data-[highlighted]:text-[var(--color-text)]">{count}</span>
      )}
      <Check
        size={14}
        className="shrink-0"
        aria-hidden="true"
        style={{
          color: "var(--color-primary)",
          opacity: active ? 1 : 0,
        }}
      />
    </DropdownMenu.Item>
  );
}
