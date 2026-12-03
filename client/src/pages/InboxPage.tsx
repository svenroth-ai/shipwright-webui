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
 * Compact-row contract (iterate-2026-11-22-w2-inbox-triage-look): one Triage-
 * style row per entry; its hover / focus action is "Answer in the terminal";
 * a click opens the full text in a light dialog (the task is one click further:
 * "Open task"). No `<textarea>` in a row. Group-by-project structure and the
 * `(N open)` count are preserved.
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
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { InboxFilterBar } from "./inbox/InboxFilterBar";
import { InboxGroupList } from "./inbox/InboxGroupList";
import { countByFilter, filterGroups, type InboxFilter } from "./inbox/inboxRowModel";
import { NewReminderDialog } from "../components/reminders/NewReminderDialog";
import { ReminderBanners } from "./inbox/ReminderBanners";
import { MailFailedBanner } from "./inbox/MailFailedBanner";
import { FoldReminders, useFoldReminders } from "./inbox/FoldReminders";
import { AssistantItems, useAssistantItems } from "./inbox/AssistantItems";
import { AssistantItemDialog } from "./inbox/AssistantItemDialog";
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
import { glossaryLookup } from "../lib/glossary";
import { applyProjectOrder, moveProject } from "../lib/triageProjectOrder";

/** One stable empty list, so the placement memos do not recompute on every render while nothing waits. */
const NO_WATCHERS: AssistantItemView[] = [];

const NOT_SET_UP = "Reminders aren't set up on this machine. They come with the Shipwright plugins.";

export default function InboxPage() {
  const { projectGroups: sessionGroups, openCount: sessionCount, isLoading: sessionsLoading, tasksLoading, tasksById } = useInboxData();
  const navigate = useNavigate();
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
  // What assistants wait on (assistant-sessions WU 6): Leadwright's open items, never the fold reminders counted above.
  const assistantItems = useAssistantItems();
  // A watcher's proposed answer (WU 12 rework) is not in the "Your assistants" group: it is placed in the session's
  // project group, under the question it answers. One whose question was answered is not listed or counted at all.
  const watchers = useMemo(() => assistantItems.items.filter((i) => isWatcherItem(i) && inboxListed(i)), [assistantItems.items]);
  const otherItems = useMemo(() => assistantItems.items.filter((i) => !isWatcherItem(i)), [assistantItems.items]);
  // Watchers are placed (and counted) once the task list is known: an unknown task would put them in Unassigned for one read.
  const placeable = useMemo(() => (tasksLoading || watchers.length === 0 ? NO_WATCHERS : watchers), [tasksLoading, watchers]);
  const openCount = sessionCount + reminders.entries.length + folds.reminders.length + otherItems.length + placeable.length;
  const isLoading = sessionsLoading || reminders.isLoading;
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
  // The sheet of a watcher's item lives here, keyed by item id, so a proposal that moves between pair and plain keeps it.
  const [watcherOpenId, setWatcherOpenId] = useState<string | null>(null);
  const openWatcher = watchers.find((w) => w.itemId === watcherOpenId);
  const onReorderProject = (movedId: string, overId: string): void => {
    // Move inside the FULL saved order (also projects with no open item today) so they keep their slot.
    const visible = orderedGroups.map((g) => g.projectId);
    const full = [...view.projectOrder, ...visible.filter((id) => !view.projectOrder.includes(id))];
    view.setProjectOrder(moveProject(full, movedId, overId));
  };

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
        small={<span data-testid="inbox-header-count">({openCount} open)</span>}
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
            >
              + New reminder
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
          operator switches between the two pages. The Inbox is simply narrower:
          its cards use the full page width like the Triage lanes. */}
      <div className="flex-1 overflow-y-auto pt-4 pb-10 md:pt-6">
        <div className="page-container density-surface">
          {isLoading && (
            // on-photo-legibility: rides bare on the photo → flipping `--muted`.
            <div className="text-sm" style={{ color: "var(--muted)" }}>
              Loading…
            </div>
          )}

          {/* What is wrong with the reminder answer, never as "nothing due" (mockup page 06). */}
          <ReminderBanners problems={reminders.problems} nameOf={nameOf} onRetry={reminders.refetch} />
          <MailFailedBanner />
          <FoldReminders reminders={folds.reminders} error={folds.error} />
          <AssistantItems items={otherItems} error={assistantItems.error} />
          {created && (
            <div className="inbox-banner is-ok" role="status" data-testid="inbox-reminder-created">
              <div className="inbox-banner-body">
                <b>Reminder created for {created.due}.</b> It shows up in the Inbox on that day.
              </div>
              <button type="button" onClick={() => setCreated(null)} aria-label="Dismiss">
                OK
              </button>
            </div>
          )}

          {!isLoading && !hasGroups && !reminders.problems.any && folds.reminders.length === 0 && otherItems.length === 0 && (
            // A07 teaching empty state — copy lifted VERBATIM from the approved
            // prototype (Spec/prototype/screens/inbox.js). One sentence + exactly
            // one action (go to the board, where the running work lives). The
            // "approval gate" jargon carries its glossary explanation right here.
            <div
              className="inbox-card flex !max-w-[600px] flex-col items-start p-6 text-left"
              data-testid="inbox-empty"
            >
              <p
                className="text-lg font-semibold"
                style={{ color: "var(--color-text)" }}
              >
                Your inbox is clear
              </p>
              <p
                className="mt-2 text-sm"
                style={{ color: "var(--color-muted)", lineHeight: 1.55 }}
                data-testid="inbox-empty-sentence"
              >
                When Shipwright needs a decision from you mid-run — a question, or
                an{" "}
                <span
                  data-testid="inbox-empty-gloss-approval-gate"
                  title={glossaryLookup("approval gate")}
                  style={{
                    textDecorationLine: "underline",
                    textDecorationStyle: "dotted",
                    cursor: "help",
                  }}
                >
                  approval gate
                </span>{" "}
                — it lands here so you never have to watch the terminal. Nothing is
                waiting right now.
              </p>
              <button
                type="button"
                onClick={() => navigate("/")}
                data-testid="inbox-empty-cta"
                className="mt-4 inline-flex items-center gap-1.5 rounded-[var(--radius-button)] px-4 py-2 pointer-coarse:min-h-[44px] text-[13px] font-semibold transition-colors"
                style={{
                  border: "1px solid var(--color-border)",
                  color: "var(--color-text)",
                  background: "var(--color-muted-bg)",
                }}
              >
                Go to the board
              </button>
            </div>
          )}

          {/* Filter chips, then one dark-glass card per project (inbox-cards.css). */}
          {hasGroups && (
            <InboxFilterBar
              counts={counts}
              active={activeFilter}
              onChange={setFilter}
              damagedLines={reminders.problems.corruptLines}
            />
          )}
          {orderedGroups.length > 0 && (
            <InboxGroupList
              groups={orderedGroups}
              tasksById={tasksById}
              collapsed={view.collapsed}
              onToggle={view.toggleCollapsed}
              onReorderProject={onReorderProject}
              reminderUi={reminderUi}
              onOpenWatcher={setWatcherOpenId}
            />
          )}
          {/* A sibling of the rows: a portaled dialog bubbles React events up the tree, and a row's click would reopen it. */}
          {openWatcher !== undefined && <AssistantItemDialog item={openWatcher} onClose={() => setWatcherOpenId(null)} />}
        </div>
      </div>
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
