/*
 * PhoneBoard — the Task Board on a phone (FR-01.38): one column at a time
 * behind the shared segmented control, a sideways swipe between columns, and
 * the filters in a sheet. Loading, error, empty and list view are the same
 * bodies as on the desktop (TaskBoardBody). No drag and drop here: with one
 * column on screen there is nowhere to drop; a card moves through its menu.
 */
import { SlidersHorizontal } from "lucide-react";
import { useMemo, useState, type ComponentProps } from "react";

import type { useBoardFilters } from "../../hooks/useBoardFilters";
import { BOARD_COLUMNS, type BoardColumn } from "../../lib/boardColumnApi";
import { BOARD_LANE_IDS, useBoardLanePrefs } from "../../lib/boardLanePrefs";
import { SegmentedControl } from "../common/SegmentedControl";
import { useSwipe } from "../common/useSwipe";
import { BoardFilterSheet } from "./BoardFilterSheet";
import { groupByColumn } from "./boardGrouping";
import { TaskBoardBody } from "./TaskBoardBody";
import { TaskCard } from "./TaskCard";
import type { TaskBoardView } from "./ViewToggle";

export const PHONE_COLUMN_KEY = "webui.boardPhoneColumn";

const LABEL: Record<BoardColumn, string> = { backlog: "Backlog", in_progress: "In progress", done: "Done" };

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

export function PhoneBoard({ filters, onViewChange, ...body }: Props) {
  const [column, setColumnState] = useState<BoardColumn>(readColumn);
  const [sheetOpen, setSheetOpen] = useState(false);
  const columns = useMemo(() => groupByColumn(body.filteredTasks), [body.filteredTasks]);
  const lanes = useBoardLanePrefs();

  const setColumn = (next: BoardColumn) => {
    setColumnState(next);
    try {
      sessionStorage.setItem(PHONE_COLUMN_KEY, next);
    } catch {
      /* private mode: the column is simply not remembered */
    }
  };

  const showColumn =
    body.view === "board" && !body.isLoading && !body.tasksError && !body.noFilterMatches && body.projectFiltered.length > 0;

  const swipe = useSwipe({
    onSwipe: (direction) => {
      const next = BOARD_COLUMNS[BOARD_COLUMNS.indexOf(column) + (direction === "left" ? 1 : -1)];
      if (next) setColumn(next);
    },
  });

  const filtered =
    filters.statusFilter.size + filters.taskStateFilter.size + filters.tagFilter.size + filters.leadTagFilter.size > 0 ||
    filters.claimFilter;
  const hidden = BOARD_LANE_IDS.filter((id) => lanes[id].hidden);
  const note = [filtered ? "filters active" : "", hidden.length ? `${hidden.join(" and ")} hidden` : ""]
    .filter(Boolean)
    .join(", ");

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
                  {LABEL[c]} <span className="phone-board-count">{columns[c].length}</span>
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
          <SlidersHorizontal size={18} aria-hidden="true" />
          {note && <span className="phone-board-filter-dot" data-testid="phone-board-filter-dot" />}
        </button>
      </div>

      {showColumn ? (
        <section
          className="phone-board-pane density-surface"
          aria-label={LABEL[column]}
          data-testid="phone-board-pane"
          data-board-column={column}
          style={swipe.style}
          {...swipe.handlers}
        >
          {columns[column].length === 0 && <div className="phone-board-none">Nothing here</div>}
          {columns[column].map((t) => (
            <TaskCard key={t.taskId} task={t} />
          ))}
        </section>
      ) : (
        <TaskBoardBody {...body} />
      )}

      <BoardFilterSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        filters={filters}
        view={body.view}
        onViewChange={onViewChange}
      />
    </div>
  );
}
