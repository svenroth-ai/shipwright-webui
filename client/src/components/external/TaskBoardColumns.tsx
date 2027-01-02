/*
 * TaskBoardColumns — the 3-column kanban grid + drag-and-drop.
 * iterate-2026-06-17-board-dnd-status-decouple.
 *
 * Extracted out of TaskBoardPage.tsx (which was at its bloat ceiling) so the
 * DnD wiring + per-column styling have a focused home. Grouping is by
 * `resolveBoardColumn(task)` = `task.boardColumn ?? deriveBoardColumn(state)`,
 * so the board column is decoupled from the machine-derived session `state`
 * (the StatePill on the card remains the liveness badge; the Launch/Resume
 * CTA still keys off `state`).
 *
 * DnD: @dnd-kit/core. PointerSensor uses an 8 px activation distance so a
 * click (open detail) / the ⋯-menu / touch tap are NOT swallowed by the
 * drag. KeyboardSensor + dnd-kit's built-in announcer give a keyboard path;
 * the ⋯-menu "Move to column" items (TaskCardMenu) are the robust fallback.
 * Dropping on the current column is a no-op (zero API calls).
 *
 * Preserved testids: task-board-columns, column-draft, column-in-progress,
 * column-done, task-card-<id>.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";

import type { ExternalTask } from "../../lib/externalApi";
import type { BoardColumn } from "../../lib/boardColumnApi";
import { groupByColumn } from "./boardGrouping";
import { useDoneGuard } from "./useDoneGuard";
import { useGrowingList } from "../../hooks/useGrowingList";
import type { AssistantChatWork } from "../../lib/assistantChatApi";
import { AssistantAssignmentCard, assignmentColumn } from "./AssistantAssignmentCard";
import { TaskCard } from "./TaskCard";
import { isReadOnlyTask, isSwChangeCard } from "../../lib/swBoard";
import { useSwColumnTrigger } from "../../hooks/useSwCardActions";

import { COLUMN_META, COLUMN_STYLES, type ColumnMeta } from "./boardColumnStyles";
import { useTabletBoardPaging } from "../../hooks/useWidthClass";
import { TabletBoardPages } from "./TabletBoardPages";

const RAIL_CLASSES = "density-surface page-container flex w-full flex-1 items-start justify-start gap-6 overflow-x-auto overflow-y-hidden pt-6 pb-8 board-end-gap board-rail snap-x snap-mandatory scroll-pl-6 md:snap-none md:scroll-pl-0 lg:justify-between lg:snap-none lg:scroll-pl-0";

/**
 * Let dnd-kit's drag listeners see only events whose target is INSIDE this
 * wrapper's own DOM. TaskCard renders dialogs (Edit task, …) through portals:
 * they sit outside the wrapper in the DOM but inside it in the REACT tree, so
 * their keydown/pointer events bubble to these listeners. Unguarded, the
 * KeyboardSensor preventDefault()s Space/Enter typed into a dialog field
 * (no space, no newline) — dnd-kit's own `target !== activator` guard is inert
 * because the wrapper sets no activator node. DOM containment is the one test
 * that tells a portal child from a real card descendant.
 */
function ownDomOnly(
  listeners: ReturnType<typeof useDraggable>["listeners"],
): NonNullable<typeof listeners> {
  const out: Record<string, (ev: React.SyntheticEvent) => void> = {};
  for (const [name, handler] of Object.entries(listeners ?? {})) {
    out[name] = (ev) => {
      if (!ev.currentTarget.contains(ev.target as Node)) return;
      (handler as (e: React.SyntheticEvent) => void)(ev);
    };
  }
  return out as NonNullable<typeof listeners>;
}

/** A card that stands for a 2.0 project has nothing to drag; a 2.0 change card has a column like every card. */
function BoardCard({ task, column }: { task: ExternalTask; column: BoardColumn }) {
  return isReadOnlyTask(task) && !isSwChangeCard(task) ? <TaskCard task={task} /> : <DraggableCard task={task} column={column} />;
}

/** A TaskCard wrapped in a dnd-kit draggable. The 8 px activation distance
 *  (sensor-level) means a tap/click still reaches the card's navigate +
 *  ⋯-menu handlers. */
function DraggableCard({ task, column }: { task: ExternalTask; column: BoardColumn }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: task.taskId,
    data: { column },
    // the title is a real link that also lifts with Space: say both, or a screen reader hides that Enter opens the task
    attributes: { roleDescription: "draggable link" },
  });
  // A board card is ONE Tab stop (FR-01.38): its title link. Mouse and touch lift the card from anywhere on it (the
  // wrapper); the keyboard lifts it with Space on the link (Enter still opens the task), through the same sensor.
  const { onKeyDown, ...pointer } = ownDomOnly(listeners) as Record<string, (ev: React.SyntheticEvent) => void>;
  const dragHandle = {
    ref: setActivatorNodeRef as React.Ref<HTMLAnchorElement>,
    onKeyDown: onKeyDown as React.KeyboardEventHandler<HTMLAnchorElement>,
    "aria-roledescription": attributes["aria-roledescription"],
    "aria-describedby": attributes["aria-describedby"],
  };
  return (
    <div
      ref={setNodeRef}
      {...pointer}
      // the wrapper only groups the card and the drag; it takes no focus of its own
      role="group"
      aria-label="Task card"
      className="rounded-[10px]"
      style={{ opacity: isDragging ? 0.4 : 1, cursor: "grab" }}
      data-testid={`task-card-draggable-${task.taskId}`}
    >
      <TaskCard task={task} dragHandle={dragHandle} />
    </div>
  );
}

const DONE_STEP = 30;

interface DroppableColumnProps {
  meta: ColumnMeta;
  items: ExternalTask[];
  assignments: AssistantChatWork[];
}

function DroppableColumn({ meta, items, assignments }: DroppableColumnProps) {
  const s = COLUMN_STYLES[meta.tone];
  const { setNodeRef, isOver } = useDroppable({ id: meta.col });
  // Done grows without end: its cards are mounted as they are scrolled to. The count stays the whole.
  const scroller = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const shown = useGrowingList(items.length, meta.col === "done" ? DONE_STEP : Number.POSITIVE_INFINITY, scroller, end);
  return (
    <div
      ref={setNodeRef}
      // Side-by-side columns share the available width after gutters and
      // navigation. board-desk.css owns the expanded width cap and tablet-board.css
      // owns portrait paging; narrower windows keep the original swipe layout.
      className="flex max-h-full w-[360px] min-w-[360px] shrink-0 snap-start flex-col overflow-hidden rounded-[var(--radius-card)] md:w-auto md:min-w-0 md:max-w-[360px] md:shrink md:grow md:basis-0"
      style={{
        // Colored-GLASS lane panel (Sven feedback 2026-07-17): a translucent
        // dark tint in the column's own colour + a backdrop blur, so the deck
        // photo shimmers through softly and the white cards pop. The dark glass
        // is what keeps the WHITE lane header AA over the photo (see COLUMN_STYLES).
        background: s.panel.bg,
        border: `1px solid ${s.panel.border}`,
        backdropFilter: "blur(14px) saturate(1.1)",
        WebkitBackdropFilter: "blur(14px) saturate(1.1)",
        boxShadow: "var(--sh-photo)",
        outline: isOver ? "2px dashed var(--color-primary)" : undefined,
        outlineOffset: isOver ? "-2px" : undefined,
      }}
      data-testid={meta.testId}
      data-board-column={meta.col}
      data-drop-over={isOver ? "true" : undefined}
    >
      <div aria-hidden="true" className="h-[3px] w-full" style={{ background: s.border }} />
      <div
        className="flex items-center gap-2 px-[14px] pb-[10px] pt-[14px] text-[13px] font-semibold uppercase tracking-[0.04em]"
        style={{ color: s.header }}
      >
        <span>{meta.title}</span>
        <span
          className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-[10px] px-1.5 text-[12px] font-bold"
          style={{ background: s.count.bg, color: s.count.fg }}
        >
          {items.length + assignments.length}
        </span>
      </div>
      {/* [&>*]:shrink-0 — bounded column-flex scroller; see
          components/common/ModalScrollBody.tsx for the invariant. NB the
          direct child is DraggableCard's wrapper div, so TaskCard's own
          shrink-0 is a grandchild and does NOT guard this container. */}
      <div ref={scroller} className="board-column-scroll sb-on-dark flex flex-1 flex-col gap-2 overflow-y-auto px-[10px] pb-[14px] [&>*]:shrink-0">
        {items.length === 0 && assignments.length === 0 && (
          <div className="py-1 text-[12px]" style={{ color: s.header }} data-testid="board-column-empty">none</div>
        )}
        {assignments.map(work=><AssistantAssignmentCard key={work.id} work={work} />)}
        {items.slice(0, shown).map((t) => (
          <BoardCard key={t.taskId} task={t} column={meta.col} />
        ))}
        {items.length > shown && <div ref={end} aria-hidden="true" className="h-px" data-testid="board-column-more" />}
      </div>
    </div>
  );
}

export function TaskBoardColumns({ tasks, assignments = [] }: { tasks: ExternalTask[]; assignments?: AssistantChatWork[] }) {
  // Memoized so the sort + regroup only runs when the task list itself changes,
  // not on every unrelated re-render (drag state, hover) — external-review perf
  // fold. The ~2 s poll returns a fresh array reference, which correctly busts
  // the memo and re-sorts.
  const columns = useMemo(() => groupByColumn(tasks), [tasks]);
  const done = useDoneGuard();
  const triggerSw = useSwColumnTrigger();
  const [activeTask, setActiveTask] = useState<ExternalTask | null>(null);
  const paged = useTabletBoardPaging();
  const touchDrag = useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } });

  // On the paged portrait board, a finger belongs to scrolling and paging.
  // A delayed swipe must not lift a card; every card, a 2.0 change's too, moves by its menu's "Move to…" there.
  // Wide layouts keep press-hold drag; mouse and keyboard work in both layouts.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    paged ? undefined : touchDrag,
    // Space lifts, Enter stays the link's own (open the task); Enter, Space or Tab drops, Escape cancels.
    useSensor(KeyboardSensor, { keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter", "Tab"] } }),
  );

  const onDragStart = useCallback(
    (ev: DragStartEvent) => {
      setActiveTask(tasks.find((t) => t.taskId === ev.active.id) ?? null);
    },
    [tasks],
  );

  const onDragEnd = (ev: DragEndEvent) => {
    setActiveTask(null);
    const { active, over } = ev;
    if (!over) return;
    const target = over.id as BoardColumn;
    const source = active.data.current?.column as BoardColumn | undefined;
    // Same-column drop → zero API calls (plan-review fold, Gemini #5).
    if (source === target) return;
    // A terminal `done` card dragged OUT of Done must reopen (done → draft)
    // so it lands UNLOCKED with a CTA, not stranded "done" + locked in the
    // new column (board-drag-done-reopen). Live cards stay a pure column move;
    // useDoneGuard holds both rules, and the assistant work card's (FR-01.82).
    const task = tasks.find((t) => t.taskId === String(active.id));
    if (!task) return;
    done.move(task, target);
    triggerSw(task, target);
  };

  const panels = COLUMN_META.map((meta) => (
    <DroppableColumn key={meta.col} meta={meta} items={columns[meta.col]} assignments={assignments.filter(work=>assignmentColumn(work)===meta.col)} />
  ));

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveTask(null)}
    >
      {paged ? (
        <TabletBoardPages railClassName={RAIL_CLASSES}>{panels}</TabletBoardPages>
      ) : (
        <div className={RAIL_CLASSES} data-testid="task-board-columns" data-page-container="true">
          {panels}
        </div>
      )}
      {/* dropAnimation={null} — dnd-kit's default drop animation flies the
          dragged clone back to the SOURCE draggable's position on release.
          A board move relocates the card to the target column (optimistic
          useSetBoardColumn) at the same instant, so the default reads as the
          clone "flipping back to the origin" while the real card is already
          at the destination. Disabling it lets the overlay just vanish on
          drop (board-drop-animation). Guard: TaskBoardColumns.dropanim.test.tsx. */}
      <DragOverlay dropAnimation={null}>
        {activeTask ? <TaskCard task={activeTask} /> : null}
      </DragOverlay>
      {done.dialog}
    </DndContext>
  );
}
