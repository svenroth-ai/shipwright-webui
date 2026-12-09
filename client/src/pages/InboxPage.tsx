/*
 * Inbox — the entries that wait for the operator (awaiting your reply).
 *
 * C7 split (2026-05-26): page reduced to a thin shell. The logical concerns
 * extracted to client/src/pages/inbox/:
 *   - useInboxData        — session/project grouping + openCount derivation.
 *   - InboxFilterBar      — the filter chips (Open / Awaiting reply / Notices).
 *   - InboxProjectSection — one card per project, foldable + reorderable.
 *   - InboxCard           — one entry: InboxRow (compact Triage row) + the
 *                           InboxDetailDialog it opens (full text, actions).
 *   - InboxResumeButton   — "Answer in the terminal" navigation CTA (A19:
 *                           replaced the clipboard-copy path — writes nothing).
 *
 * Row contract (FR-01.38): one row per entry; its actions appear on hover or
 * focus with a mouse, behind a three-dot button and a swipe on a phone or tablet.
 * A click opens the details: a panel right of the list on a desktop and a tablet
 * held sideways, a bottom sheet otherwise. No `<textarea>` in a row.
 * Group-by-project structure and the `(N open)` count are preserved.
 *
 * Load-bearing testids:
 *   inbox-page, inbox-empty, inbox-session-<uuid>, inbox-item-<toolUseId>,
 *   inbox-header-count, inbox-row-<key>-id (the session id),
 *   inbox-project-group-<projectId>, inbox-project-group-toggle-<projectId>,
 *   inbox-group-handle-<projectId>, inbox-group-count-<projectId>,
 *   inbox-group-color-<projectId>, inbox-card-<key> (the row),
 *   inbox-resume-<key>, inbox-filter-<all|awaiting|notices>.
 *
 * Triage look (iterate-2026-11-13-inbox-triage-look): dark-glass cards, project
 * groups foldable + reorderable (remembered in localStorage), same body box as
 * the Triage page.
 */
import { Skeleton } from "../components/common/Skeleton";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Plus } from "lucide-react";
import { DetailProvider } from "../components/common/detailSelection";
import { useDetailPanel } from "../hooks/useDetailPanel";
import { useForgetDraftsOnLeave } from "../lib/useDraft";
import { useForgetDecisionFailuresOnLeave } from "../components/assistant-items/useItemDecision";
import { useWidthClass } from "../hooks/useWidthClass";
import { InboxFilterBar } from "./inbox/InboxFilterBar";
import { InboxGroupList } from "./inbox/InboxGroupList";
import { InboxEmptyState } from "./inbox/InboxEmptyState";
import { countByFilter, filterGroups, type InboxFilter } from "./inbox/inboxRowModel";
import { NewReminderDialog } from "../components/reminders/NewReminderDialog";
import { ReminderBanners } from "./inbox/ReminderBanners";
import { MailFailedBanner } from "./inbox/MailFailedBanner";
import { useReminderMail } from "../hooks/useReminderMail";
import { FoldReminders, useFoldReminders } from "./inbox/FoldReminders";
import { AssistantItems, useAssistantItems } from "./inbox/AssistantItems";
import { AssistantItemDialog } from "../components/assistant-items/AssistantItemDialog";
import { inboxListed, isWatcherItem, placeWatcherItems, rowIdentity, watchersShownUnder, withWatcherCounts } from "./inbox/watcherPlacement";
import { itemKeys, type AssistantItemView } from "../lib/itemsApi";
import { ReminderStartDialog } from "./inbox/ReminderStartDialog";
import { useInboxData } from "./inbox/useInboxData";
import { mergeReminders, useInboxReminders } from "./inbox/useInboxReminders";
import { useReminderActions } from "./inbox/useReminderActions";
import { PageHead } from "../components/common/PageHead";
import { useInboxViewState } from "../hooks/useInboxViewState";
import { useProjectFilter } from "../hooks/useProjectFilter";
import { useProjects } from "../hooks/useProjects";
import { applyProjectOrder, moveProject } from "../lib/triageProjectOrder";

/** One stable empty list, so the placement memos do not recompute on every render while nothing waits. */
const NO_WATCHERS: AssistantItemView[] = [];

/** Fold key of the "Your assistants" panel, kept with the project folds. */
const ASSISTANTS_GROUP = "_assistants";

const NOT_SET_UP = "Reminders aren't set up on this machine. They come with the Shipwright plugins.";

export default function InboxPage() {
  useForgetDraftsOnLeave();
  useForgetDecisionFailuresOnLeave();
  const { projectGroups: sessionGroups, openCount: sessionCount, isLoading: sessionsLoading, tasksLoading, tasksById } = useInboxData();
  const view = useInboxViewState();
  // Reminders + expired parked triage (campaign reminders-webui, W3): one shared read, merged into the project groups.
  const reminders = useInboxReminders();
  const { data: projects = [] } = useProjects();
  const { activeProjectId } = useProjectFilter();
  const realProjects = useMemo(() => projects.filter((p) => !p.synthesized), [projects]);
  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p] as const)), [projects]);
  const projectGroups = useMemo(
    () => mergeReminders(sessionGroups, reminders.entries, projectsById),
    [sessionGroups, reminders.entries, projectsById],
  );
  // Assistant learnings waiting for a fold (assistant-sessions WU 10): not tied to a project, shown above the groups.
  const folds = useFoldReminders();
  const mail = useReminderMail(); // the failed-mail banner sits above the rows: the skeleton waits for it too
  // What assistants wait on (assistant-sessions WU 6): Leadwright's open items, never the fold reminders counted above.
  const assistantItems = useAssistantItems();
  // A watcher's proposed answer (WU 12 rework) is not in the "Your assistants" group: it is placed in the session's
  // project group, under the question it answers. One whose question was answered is not listed or counted at all.
  const watchers = useMemo(() => assistantItems.items.filter((i) => isWatcherItem(i) && inboxListed(i)), [assistantItems.items]);
  const otherItems = useMemo(() => assistantItems.items.filter((i) => !isWatcherItem(i)), [assistantItems.items]);
  // Watchers are placed (and counted) once the task list is known: an unknown task would put them in Unassigned for one read.
  const placeable = useMemo(() => (tasksLoading || watchers.length === 0 ? NO_WATCHERS : watchers), [tasksLoading, watchers]);
  const openCount = sessionCount + reminders.entries.length + folds.reminders.length + otherItems.length + placeable.length;
  // The skeleton stands only for the sources that place ROWS (sessions, tasks, reminders): the rows never jump (FR-01.64).
  // Leadwright's items, the fold reminders and the mail status can be slow (seconds), so rows never wait for them.
  const isLoading = sessionsLoading || tasksLoading || reminders.isLoading;
  const latePending = assistantItems.isPending || folds.isPending || mail.isPending;
  // Where the late sources sit is decided once, when the rows first show: above the rows when they had all answered by
  // then (the usual layout), else below them, so a late answer never pushes a row down.
  const lateSlot = useRef<"top" | "below" | null>(null);
  if (lateSlot.current === null && !isLoading) lateSlot.current = latePending ? "below" : "top";
  const lateBelow = lateSlot.current === "below";
  const nameOf = (id: string): string => projectsById.get(id)?.name ?? id;
  const { ui: reminderUi, startModal } = useReminderActions();
  const [newOpen, setNewOpen] = useState(false);
  const [created, setCreated] = useState<{ due: string; projectName: string } | null>(null);
  // "Creating in" only for a genuine single-project selection; All projects (or Unassigned) gets a picker.
  const scopedProject = realProjects.find((p) => p.id === activeProjectId);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const counts = useMemo(() => withWatcherCounts(countByFilter(projectGroups), placeable.length), [projectGroups, placeable.length]);
  // A filter whose last entry just left (polling) falls back to all, never an empty page.
  const activeFilter: InboxFilter = counts[filter] > 0 ? filter : "all";
  // ...and the choice itself is reset, so a later notice does not silently narrow the list again.
  useEffect(() => {
    if (filter !== activeFilter) setFilter(activeFilter);
  }, [filter, activeFilter]);

  // Proposals whose question row changed under them since the last items read, with when they were held: shown plain
  // until a read that LANDED after the hold (not merely a settled request: a cancelled or failed re-read keeps them held).
  const [held, setHeld] = useState<ReadonlyMap<string, number>>(() => new Map());
  const holdPlain = useMemo(() => new Set(held.keys()), [held]);
  const readAt = assistantItems.readAt;
  useEffect(() => {
    setHeld((h) => {
      const keep = [...h].filter(([, at]) => at >= readAt);
      return keep.length === h.size ? h : new Map(keep);
    });
  }, [readAt]);
  // The groups follow the user's own project order (drag handle on a group).
  const orderedGroups = useMemo(
    () =>
      applyProjectOrder(
        placeWatcherItems(filterGroups(projectGroups, activeFilter), watchersShownUnder(activeFilter) ? placeable : [], tasksById, projectsById, holdPlain).map((g) => ({
          ...g,
          id: g.projectId,
        })),
        view.projectOrder,
      ),
    [projectGroups, activeFilter, placeable, tasksById, projectsById, holdPlain, view.projectOrder],
  );
  const hasGroups = projectGroups.length > 0 || placeable.length > 0;
  // The Inbox reads every 3 s, the items every 30 s: when the question row a proposal sat under leaves or is replaced by
  // another question (answered in the terminal), the proposal's own status is stale. Read the items again at once, and
  // until that read lands show a proposal that would move under ANOTHER question plain, never as that question's answer.
  const qc = useQueryClient();
  // Only a change of the question ROW counts (it left, or another question took its place, also under the same key); a proposal that turns plain because
  // its own status changed (open -> unknown) triggers no read, so one read never causes the next.
  const anchors = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of placeWatcherItems(projectGroups, placeable, tasksById, projectsById)) {
      for (const w of g.watchers ?? []) if (w.pairedWith !== null) m.set(w.item.itemId, w.pairedWith.question);
    }
    return m;
  }, [projectGroups, placeable, tasksById, projectsById]);
  const anchorsBefore = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const rows = new Set(projectGroups.flatMap((g) => g.sessions.flatMap((sg) => sg.items.map((i) => rowIdentity(sg.sessionUuid, i)))));
    const listed = new Set(placeable.map((w) => w.itemId));
    const stale = [...anchorsBefore.current]
      .filter(([id, row]) => listed.has(id) && (!rows.has(row) || (anchors.has(id) && anchors.get(id) !== row)))
      .map(([id]) => id);
    anchorsBefore.current = anchors;
    if (stale.length === 0) return;
    const now = Date.now();
    setHeld((h) => new Map([...h, ...stale.map((id) => [id, now] as const)]));
    void qc.invalidateQueries({ queryKey: itemKeys.list });
  }, [anchors, projectGroups, placeable, qc]);
  // One open entry for the whole page. A watcher item's details live here, keyed by item id, so a proposal that moves
  // between pair and plain keeps them.
  const [selected, setSelected] = useState<string | null>(null);
  const openWatcher = watchers.find((w) => `a:${w.itemId}` === selected);
  const withPanel = useDetailPanel();
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const phone = useWidthClass() === "compact";
  const onReorderProject = (movedId: string, overId: string): void => {
    // Move inside the FULL saved order (also projects with no open item today) so they keep their slot.
    const visible = orderedGroups.map((g) => g.projectId);
    const full = [...view.projectOrder, ...visible.filter((id) => !view.projectOrder.includes(id))];
    view.setProjectOrder(moveProject(full, movedId, overId));
  };

  const lateBanners = (
    <>
      <MailFailedBanner />
      <FoldReminders reminders={folds.reminders} error={folds.error} />
    </>
  );
  const lateItems = (
    <AssistantItems
      items={otherItems}
      error={assistantItems.error}
      isCollapsed={view.collapsed.has(ASSISTANTS_GROUP)}
      onToggle={() => view.toggleCollapsed(ASSISTANTS_GROUP)}
    />
  );

  return (
    <div
      className="flex h-full flex-col"
      style={{ background: "var(--color-bg)" }}
      data-testid="inbox-page"
    >
      {/* A05: shared <PageHead> — 92px anthracite bar. The "(N open)" count keeps
          its load-bearing testid and its real data source (openCount). */}
      <PageHead
        title="Inbox"
        small={<span data-testid="inbox-header-count">({isLoading || latePending ? "–" : openCount} open)</span>}
        testId="inbox-header"
        actions={
          <>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                if (reminders.problems.notSetUp) return;
                setCreated(null);
                setNewOpen(true);
              }}
              disabled={realProjects.length === 0}
              // aria-disabled (not disabled) keeps it focusable, so keyboard and screen-reader users reach the reason.
              aria-disabled={reminders.problems.notSetUp || undefined}
              aria-describedby={reminders.problems.notSetUp ? "inbox-new-reminder-off" : undefined}
              title={reminders.problems.notSetUp ? NOT_SET_UP : undefined}
              data-testid="inbox-new-reminder"
              aria-label={phone ? "New reminder" : undefined}
            >
              {phone ? <Plus size={20} aria-hidden="true" /> : "+ New reminder"}
            </button>
            {/* A sibling, not a child: the button keeps its name "+ New reminder"; this is its description. */}
            {reminders.problems.notSetUp && (
              <span id="inbox-new-reminder-off" className="sr-only">
                {NOT_SET_UP}
              </span>
            )}
          </>
        }
      />

      {/* Body — the SAME box as the Triage page (same scroller padding, same
          .page-container), so the content's left edge does not jump when the
          operator switches between the two pages. With a panel, open details
          sit right of the list, level with its top. */}
      <DetailProvider selected={selected} onSelect={setSelected} panel={withPanel ? panel : null}>
        <div className="inbox-body flex min-h-0 flex-1">
          <div className="inbox-scroll sb-on-dark min-w-0 flex-1 overflow-y-auto pt-4 pb-10 md:pt-6">
            <div className="page-container density-surface inbox-column" data-testid="inbox-list-column" data-stack={withPanel ? undefined : ""}>
              {isLoading && <Skeleton rows={4} label="Loading inbox" testId="inbox-skeleton" />}
              {!isLoading && (
                <>

                  {/* What is wrong with the reminder answer, never as "nothing due" (mockup page 06). */}
                  <ReminderBanners problems={reminders.problems} nameOf={nameOf} onRetry={reminders.refetch} />
                  {!lateBelow && lateBanners}
                  {created && (
                    <div className="inbox-banner is-ok" role="status" data-testid="inbox-reminder-created">
                      <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <div className="inbox-banner-body">
                        <b>Reminder created for {created.due}.</b> It shows up in the Inbox on that day.
                      </div>
                      <button type="button" onClick={() => setCreated(null)} aria-label="Dismiss">
                        OK
                      </button>
                    </div>
                  )}

                  {/* Filter pills (above the banners on a phone), then one dark panel per group. */}
                  {hasGroups && (
                    <InboxFilterBar counts={counts} active={activeFilter} onChange={setFilter} damagedLines={reminders.problems.corruptLines} />
                  )}
                  {!lateBelow && lateItems}

                  {!latePending && !hasGroups && !reminders.problems.any && folds.reminders.length === 0 && otherItems.length === 0 && (
                    <InboxEmptyState />
                  )}

                  {orderedGroups.length > 0 && (
                    <InboxGroupList
                      groups={orderedGroups}
                      tasksById={tasksById}
                      collapsed={view.collapsed}
                      onToggle={view.toggleCollapsed}
                      onReorderProject={onReorderProject}
                      reminderUi={reminderUi}
                      onOpenWatcher={(id) => setSelected(`a:${id}`)}
                    />
                  )}
                  {lateBelow && lateBanners}
                  {lateBelow && lateItems}
                </>
              )}
              {/* A sibling of the rows: a portal bubbles React events up the tree, and a row's click would reopen it. */}
              {openWatcher !== undefined && <AssistantItemDialog item={openWatcher} onClose={() => setSelected(null)} />}
            </div>
          </div>
          {withPanel && <aside ref={setPanel} className="inbox-panel" data-testid="inbox-detail-panel" />}
        </div>
      </DetailProvider>
      {newOpen && (
        <NewReminderDialog
          open={newOpen}
          onOpenChange={setNewOpen}
          projects={realProjects}
          scopedProject={scopedProject}
          onCreated={setCreated}
        />
      )}
      <ReminderStartDialog modal={startModal} />
    </div>
  );
}
