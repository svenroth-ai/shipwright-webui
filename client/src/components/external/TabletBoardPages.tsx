import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { BOARD_COLUMNS, type BoardColumn } from '../../lib/boardColumnApi';
import { BOARD_COLUMN_LABEL } from '../../lib/boardColumnLabels';
import { useSwipe } from '../common/useSwipe';
import '../../styles/tablet-board.css';

const RAIL_TEST_ID = 'task-board-columns';

function centerColumn(scroller: HTMLDivElement | null, column: BoardColumn) {
  const panel = scroller?.querySelector<HTMLElement>(`[data-board-column="${column}"]`);
  if (!scroller || !panel) return false;
  const bounds = scroller.getBoundingClientRect();
  const target = panel.getBoundingClientRect();
  const left = scroller.scrollLeft + target.left - bounds.left - (bounds.width - target.width) / 2;
  scroller.scrollTo({ left });
  return true;
}

export function TabletBoardPages({ children, railClassName }: { children: ReactNode; railClassName: string }) {
  const rail = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<BoardColumn>(BOARD_COLUMNS[0]);

  useLayoutEffect(() => {
    const scroller = rail.current;
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    // A sidebar or window resize changes the center without changing the page.
    const observer = new ResizeObserver(() => centerColumn(scroller, selected));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [selected]);

  const goTo = (column: BoardColumn) => {
    if (centerColumn(rail.current, column)) setSelected(column);
  };

  const swipe = useSwipe({ onSwipe: (direction) => {
    const next = BOARD_COLUMNS[BOARD_COLUMNS.indexOf(selected) + (direction === 'left' ? 1 : -1)];
    if (next) goTo(next);
  } });

  return (
    <div className="tablet-board-pages">
      <div
        ref={rail}
        data-testid={RAIL_TEST_ID}
        data-page-container="true"
        className={`${railClassName} tablet-board-rail`}
        style={swipe.style}
        {...swipe.handlers}
        onFocus={(event) => {
          const panel = (event.target as HTMLElement).closest<HTMLElement>('[data-board-column]');
          if (panel && event.currentTarget.contains(panel) && (event.target as HTMLElement).matches(':focus-visible')) {
            goTo(panel.dataset.boardColumn as BoardColumn);
          }
        }}
      >
        {children}
      </div>
      <div className="tablet-board-dots" role="group" aria-label="Board columns" data-testid="board-column-pages">
        {BOARD_COLUMNS.map((column) => (
          <button key={column} type="button" aria-label={BOARD_COLUMN_LABEL[column]} aria-current={selected === column || undefined} onClick={() => goTo(column)}>
            <span aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
