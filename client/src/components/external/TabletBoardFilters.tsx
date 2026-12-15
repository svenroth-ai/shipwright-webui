import { SlidersHorizontal } from 'lucide-react';
import { useState, type ComponentProps, type RefObject } from 'react';
import { BOARD_LANE_IDS, useBoardLanePrefs } from '../../lib/boardLanePrefs';
import { BoardFilterSheet } from './BoardFilterSheet';

export function TabletBoardFilters({ triggerRef, focusReplacement, ...props }: Pick<ComponentProps<typeof BoardFilterSheet>, 'filters' | 'view' | 'onViewChange' | 'projectGrade'> & { triggerRef: RefObject<HTMLButtonElement | null>; focusReplacement: () => boolean }) {
  const [open, setOpen] = useState(false);
  const { statusFilter, taskStateFilter, tagFilter, leadTagFilter, claimFilter } = props.filters;
  const lanes = useBoardLanePrefs();
  const active = statusFilter.size + taskStateFilter.size + tagFilter.size + leadTagFilter.size > 0 ||
    claimFilter || BOARD_LANE_IDS.some((lane) => lanes[lane].hidden);

  return (
    <>
      <button ref={triggerRef} className="tablet-board-filter" type="button" aria-label="View and filters" aria-haspopup="dialog" data-active={active || undefined} onClick={() => setOpen(true)}>
        <SlidersHorizontal size={18} aria-hidden="true" />
      </button>
      <BoardFilterSheet {...props} open={open} onOpenChange={setOpen} title="View and filters" showLaneReset
        onCloseAutoFocus={(event) => {
          if (triggerRef.current?.isConnected) return;
          // Rotation removed the trigger. A report above this sheet keeps
          // focus; otherwise pass it to the replacement toolbar.
          if (document.querySelector('[role="dialog"][data-compliance-layer]') || focusReplacement()) event.preventDefault();
        }}
      />
    </>
  );
}
