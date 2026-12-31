/*
 * PhoneBoard — the Task Board on a phone (FR-01.38): one column at a time
 * behind the shared segmented control, a sideways swipe between columns, and
 * the filters in a sheet. Loading, error and empty are the same bodies as on
 * the desktop (TaskBoardBody); the list view has its own phone rows. No drag
 * and drop here: with one column on screen there is nowhere to drop; a card
 * moves through its menu.
 */
import { Filter } from "lucide-react";
import { useMemo, useRef, useState, type ComponentProps, type RefObject } from "react";

import { useGrowingList } from "../../hooks/useGrowingList";
import type { ExternalTask } from "../../lib/externalApi";
import type { useBoardFilters } from "../../hooks/useBoardFilters";
import { BOARD_COLUMNS, type BoardColumn } from "../../lib/boardColumnApi";
import { BOARD_COLUMN_LABEL as LABEL } from "../../lib/boardColumnLabels";
import { BOARD_LANE_IDS, showAllLanes, useBoardLanePrefs } from "../../lib/boardLanePrefs";
import { SegmentedControl } from "../common/SegmentedControl";
import { useSwipe } from "../common/useSwipe";
import { BoardFilterSheet } from "./BoardFilterSheet";
import { groupByColumn } from "./boardGrouping";
import type { PhoneListSort } from "./phoneListSort";
import { AssistantAssignmentCard, assignmentColumn } from "./AssistantAssignmentCard";
import { PhoneTaskList } from "./PhoneTaskList";
import { TaskBoardBody } from "./TaskBoardBody";
import { TaskCard } from "./TaskCard";
import type { TaskBoardView } from "./ViewToggle";

export const PHONE_COLUMN_KEY = "webui.boardPhoneColumn";

function readColumn(): BoardColumn {
  try {
    const stored = sessionStorage.getItem(PHONE_COLUMN_KEY) as BoardColumn | null;
    return stored && BOARD_COLUMNS.includes(stored) ? stored : "backlog";
  } catch {
    return "backlog";
  }
}

type Props = ComponentProps<typeof TaskBoardBody> & {
  filters: ReturnType<typeof useBoardFilters>;
  onViewChange: (view: TaskBoardView) => void;
};

const DONE_STEP = 30;

/** The column's cards, mounted as they are scrolled to (Done grows without end). */
function PhoneCards({ tasks, step, scroller }: { tasks: ExternalTask[]; step: number; scroller: RefObject<HTMLElement | null> }) {
  const end = useRef<HTMLDivElement>(null);
  const shown = useGrowingList(tasks.length, step, scroller, end);
  return (
    <>
      {tasks.slice(0, shown).map((t) => (
        <TaskCard key={t.taskId} task={t} />
      ))}
      {tasks.length > shown && <div ref={end} aria-hidden="true" style={{ height: 1, flexShrink: 0 }} />}
    </>
  );
}

export function PhoneBoard({ filters, onViewChange, ...body }: Props) {
  const [column, setColumnState] = useState<BoardColumn>(readColumn);
  const [sheetOpen, setSheetOpen] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const assignments = body.assignments ?? [];
  const columns = useMemo(() => groupByColumn(body.filteredTasks), [body.filteredTasks]);
  const lanes = useBoardLanePrefs();
  const [sort, setSort] = useState<PhoneListSort>("updated-desc");

  const setColumn = (next: BoardColumn) => {
    setColumnState(next);
    try {
      sessionStorage.setItem(PHONE_COLUMN_KEY, next);
    } catch {
      /* private mode: the column is simply not remembered */
    }
  };

  const ready = !body.isLoading && !body.tasksError && !body.noFilterMatches && (body.projectFiltered.length > 0 || assignments.length > 0);
  const showColumn = ready && body.view === "board";

  const swipe = useSwipe({
    onSwipe: (direction) => {
      const next = BOARD_COLUMNS[BOARD_COLUMNS.indexOf(column) + (direction === "left" ? 1 : -1)];
      if (next) setColumn(next);
    },
  });

  const picked =
    filters.statusFilter.size + filters.taskStateFilter.size + filters.tagFilter.size + filters.leadTagFilter.size +
    (filters.claimFilter ? 1 : 0);
  const search = filters.search.trim();
  const narrowed = Boolean(search || picked);
  // A hidden lane counts too: the button and the line below it always agree.
  const hidden = BOARD_LANE_IDS.filter((id) => lanes[id].hidden);
  const total = picked + hidden.length;
  const active = [search ? `search “${search}”` : "", total ? `${total} ${total === 1 ? "filter" : "filters"}` : ""]
    .filter(Boolean)
    .join(", ");
  const note = [narrowed ? "filters active" : "", hidden.length ? `${hidden.join(" and ")} hidden` : ""]
    .filter(Boolean)
    .join(", ");
  const clearAll = () => {
    filters.clearAllFilters();
    showAllLanes();
  };

  return (
    <div className="phone-board">
      <div className="phone-board-bar">
        {body.view === "board" ? (
          <SegmentedControl<BoardColumn>
            label="Column"
            value={column}
            onChange={setColumn}
            testId="phone-board-columns"
            options={BOARD_COLUMNS.map((c) => ({
              value: c,
              label: (
                <>
                  {LABEL[c]} <span className="phone-board-count">{body.isLoading ? "–" : columns[c].length + assignments.filter(work=>assignmentColumn(work)===c).length}</span>
                </>
              ),
            }))}
          />
        ) : (
          <span className="phone-board-viewname">List view</span>
        )}
        <button
          type="button"
          className="phone-board-filter"
          aria-label={note ? `Filters and view (${note})` : "Filters and view"}
          aria-haspopup="dialog"
          data-active={note ? true : undefined}
          onClick={() => setSheetOpen(true)}
          data-testid="phone-board-filter"
        >
          <Filter size={20} aria-hidden="true" />
        </button>
      </div>

      {active && (
        <div className="phone-board-active" data-testid="phone-board-active">
          <span>{active} active</span>
          <button type="button" onClick={clearAll} data-testid="phone-board-clear">
            Clear filters
          </button>
        </div>
      )}

      {showColumn ? (
        <section
          ref={pane}
          className="phone-board-pane density-surface"
          aria-label={LABEL[column]}
          data-testid="phone-board-pane"
          data-board-column={column}
          style={swipe.style}
          {...swipe.handlers}
        >
          {columns[column].length === 0 && !assignments.some(work=>assignmentColumn(work)===column) && (
            <div className="phone-board-none">{narrowed ? "No tasks match" : "Nothing here yet"}</div>
          )}
          {assignments.filter(work=>assignmentColumn(work)===column).map(work=><AssistantAssignmentCard key={work.id} work={work}/>)}
          <PhoneCards key={column} tasks={columns[column]} step={column === "done" ? DONE_STEP : Number.POSITIVE_INFINITY} scroller={pane} />
        </section>
      ) : ready ? (
        <PhoneTaskList assignments={assignments} tasks={body.filteredTasks} labels={LABEL} sort={sort} />
      ) : (
        <TaskBoardBody {...body} />
      )}

      <BoardFilterSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        filters={filters}
        view={body.view}
        onViewChange={onViewChange}
        sort={sort}
        onSortChange={setSort}
      />
    </div>
  );
}
