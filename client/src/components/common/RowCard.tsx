/*
 * RowCard — the list row with actions (FR-01.38), a shared primitive: the Inbox
 * uses it for session entries, reminders, parked triage and assistant items.
 * With a mouse its buttons sit in a fixed zone that is empty until hover or
 * keyboard focus (a narrow row shows a three-dot button instead), so the row
 * never changes height. A phone or tablet has the three-dot button and a
 * sideways swipe, both offering the same actions; a swipe never runs one. The
 * three-dot menu leads with "Open details", as a click on the row does.
 * Styles: styles/row-card.css.
 */
import { FileText } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import { RowMoreMenu, type RowAction } from "./RowMoreMenu";
import { SwipeRow } from "./SwipeRow";
import { useDetailPanel } from "../../hooks/useDetailPanel";
import { useInputMode, useWidthClass } from "../../hooks/useWidthClass";

/** Clicks on interactive bits and on the selectable id must not open the details. */
const NO_OPEN = "button,a,input,select,textarea,label,[data-no-open]";

interface Props {
  /** Test ids: `<idPrefix>-actions-<rowKey>` (the zone) and `<idPrefix>-<rowKey>-more|menu|swipe-<action>`. */
  idPrefix: string;
  rowKey: string;
  testId: string;
  className?: string;
  selected: boolean;
  onOpen: () => void;
  /** Accessible name of the three-dot button. */
  menuLabel: string;
  actions: readonly RowAction[];
  /** The actions a swipe to the right shows; a swipe to the left shows the others. */
  leading: readonly string[];
  /** The actions a swipe to the left shows; without it, all that are not `leading`. */
  trailing?: readonly string[];
  /** No three-dot button (an entry that takes no action). */
  noMenu?: boolean;
  /** The mouse buttons. */
  zone: ReactNode;
  /** Chip, title and any text under them. */
  main: ReactNode;
  meta: ReactNode;
  /** A line under the row that is always visible (errors, why a button is off). */
  foot?: ReactNode;
  describedBy?: string;
  dataAttrs?: Record<`data-${string}`, string>;
}

export function RowCard({ idPrefix, rowKey, testId, className, selected, onOpen, menuLabel, actions, leading, trailing, noMenu, zone, main, meta, foot, describedBy, dataAttrs }: Props) {
  const mouse = useInputMode() === "mouse";
  const phone = useWidthClass() === "compact";
  const showZone = mouse && !phone && actions.length > 0;
  const details: RowAction = { id: "details", label: "Open details", icon: <FileText size={18} />, onSelect: onOpen };
  // An action that itself opens the details stands in for the general entry.
  const menu: RowAction[] = actions.some((a) => a.opensDetails) ? [...actions] : [details, ...actions];
  // Opening the panel narrows the list and re-wraps it: keep the open entry in view.
  const row = useRef<HTMLDivElement>(null);
  const beside = useDetailPanel();
  useEffect(() => {
    if (!selected || !beside) return;
    const frame = requestAnimationFrame(() => row.current?.scrollIntoView?.({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [selected, beside]);

  return (
    <div
      ref={row}
      role="listitem"
      className={`rowc${className ? ` ${className}` : ""}`}
      data-testid={testId}
      data-zone={showZone ? "true" : undefined}
      aria-current={selected ? "true" : undefined}
      aria-describedby={describedBy}
      {...dataAttrs}
      onClick={(e) => {
        // A popover rendered elsewhere still bubbles its clicks up to the row.
        if (!e.currentTarget.contains(e.target as Node)) return;
        if ((e.target as HTMLElement).closest(NO_OPEN)) return;
        // Dragging across the row's text to select it must not open the details.
        const sel = window.getSelection();
        if (sel?.toString() && sel.anchorNode && e.currentTarget.contains(sel.anchorNode)) return;
        onOpen();
      }}
    >
      <SwipeRow
        enabled={!mouse}
        testIdBase={`${idPrefix}-${rowKey}`}
        leading={actions.filter((a) => leading.includes(a.id))}
        trailing={actions.filter((a) => (trailing ? trailing.includes(a.id) : !leading.includes(a.id)))}
      >
        <div className="rowc-card">
          <div className="rowc-in">
            <div className="rowc-main">{main}</div>
            {showZone && (
              <div className="rowc-zone" data-no-open data-testid={`${idPrefix}-actions-${rowKey}`}>
                {zone}
              </div>
            )}
            <div className="rowc-meta">{meta}</div>
            {!noMenu && (
              <div className="rowc-more" data-no-open>
                <RowMoreMenu label={menuLabel} actions={menu} testIdBase={`${idPrefix}-${rowKey}`} />
              </div>
            )}
            {foot && <div className="rowc-foot">{foot}</div>}
          </div>
        </div>
      </SwipeRow>
    </div>
  );
}
