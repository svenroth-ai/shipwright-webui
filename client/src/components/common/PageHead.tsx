/*
 * PageHead — the ONE title bar, 92px, everywhere (A05, FR-01.48, AC1).
 *
 * Uniformity that depends on eight pages each remembering the same Tailwind
 * classes is uniformity that drifts again by A18. So the shared component IS the
 * mechanism: Board, Projects, Inbox, Triage, Settings and Diagnostics all render
 * <PageHead>, and the geometry (92px min-height, 32px gutter) lives once in
 * `.page-head` / `.page-head .inner` (styles/type-scale.css). Mission Control
 * keeps its own `.mc-top` (asymmetric back-arrow gutter) — see TaskDetailHeader.
 *
 * The OUTER element is block layout with min-height (NOT flex) — the prototype's
 * own warning (styles.css:123): making it flex breaks the inner's max-width +
 * margin:auto centring. The taupe ground + the .on-photo token flip render the
 * title/sub white-on-anthracite by construction.
 *
 * Mobile shell (FR-01.38): the row has three parts — lead (title), tools and the
 * end cluster. `search` adds the header search (magnifier right-most); useHeaderFit
 * keeps the controls from overlapping. On a phone the tools take a second row.
 */

import { Search } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { useWidthClass } from '../../hooks/useWidthClass';
import { HeaderSearchField, type HeaderSearchApi } from '../shell/HeaderSearch';
import { useHeaderFit } from '../shell/useHeaderFit';
import { PageBack, type PageBackTarget } from './PageBack';

interface PageHeadProps {
  /** The page title (rendered as `.page-title`, 20/28/600). Omit when `left` is used. */
  title?: ReactNode;
  /** Inline muted suffix after the title, e.g. a "(3 open)" count. */
  small?: ReactNode;
  /** Optional sub-line under the title (`.page-sub`, 13px muted). */
  sub?: ReactNode;
  /**
   * Escape hatch for the left cluster — used by the Task Board, whose "title" is
   * a project switcher + view toggle rather than a text heading. When given it
   * REPLACES the default title block.
   */
  left?: ReactNode;
  /** Extra classes for the left cluster (Board passes `chrome-dark-controls`). */
  leftClassName?: string;
  /** Right-hand actions slot (buttons, create controls). */
  actions?: ReactNode;
  /** Extra classes for the actions cluster (Board passes `chrome-dark-controls`). */
  actionsClassName?: string;
  /** Board: widen the inner box to 1600 to track `.board-container`. */
  wide?: boolean;
  /** Controls between title and actions; on a narrow bar they take a second row. */
  tools?: ReactNode;
  toolsClassName?: string;
  /** `end` keeps the tools right-aligned next to the actions. */
  toolsAlign?: 'start' | 'end';
  /** Back arrow before the title (a pushed phone screen). */
  back?: PageBackTarget;
  /** Opt into the header search. */
  search?: HeaderSearchApi;
  /** `start` puts the magnifier before the actions, on screen and in Tab order. */
  searchPlacement?: 'start' | 'end';
  /** The narrow touch toolbar exposes only controls that fit on one row. */
  singleRow?: boolean;
  /** testid on the `<header>` element. */
  testId?: string;
  /** testid on the title `<h1>`. */
  titleTestId?: string;
}

export function PageHead({
  title,
  small,
  sub,
  left,
  leftClassName,
  actions,
  actionsClassName,
  wide = false,
  testId,
  titleTestId,
  tools,
  toolsClassName,
  toolsAlign = 'start',
  search,
  searchPlacement = 'end',
  back,
  singleRow = false,
}: PageHeadProps) {
  const ref = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const returnSearchFocus = useRef(false);
  const compact = useWidthClass() === 'compact';
  const [userOpened, setUserOpened] = useState(false);
  const searchOpen = !!search && (userOpened || search.value !== '');
  useHeaderFit(ref, compact, searchOpen, singleRow);

  useLayoutEffect(() => {
    if (!searchOpen && returnSearchFocus.current) {
      returnSearchFocus.current = false;
      toggleRef.current?.focus();
    }
  }, [searchOpen]);

  const closeSearch = () => {
    returnSearchFocus.current = true;
    setUserOpened(false);
  };
  const hasActions = actions !== undefined && actions !== null;

  return (
    <header ref={ref} className="page-head" data-testid={testId} data-single-row={singleRow || undefined} data-search={searchOpen ? 'open' : undefined}>
      <div className={`inner${wide ? ' wide' : ''}`}>
        {back && <PageBack {...back} />}
        {left !== undefined ? (
          <div className={`page-head-lead flex min-w-0 items-center gap-3${leftClassName ? ` ${leftClassName}` : ''}`}>
            {title && <h1 className="sr-only">{title}</h1>}
            {left}
          </div>
        ) : (
          <div className="page-head-lead min-w-0">
            <h1 className="page-title" data-testid={titleTestId}>
              {title}
              {small !== undefined && small !== null && <small>{small}</small>}
            </h1>
            {sub !== undefined && sub !== null && <div className="page-sub">{sub}</div>}
          </div>
        )}
        {search && searchOpen && <HeaderSearchField api={search} autoFocus={userOpened} onClose={closeSearch} />}
        {tools ? (
          <div className={`page-head-tools${toolsAlign === 'end' ? ' page-head-tools--end' : ''}${toolsClassName ? ` ${toolsClassName}` : ''}`}>
            {tools}
          </div>
        ) : null}
        {(hasActions || search) && (
          <div className={`page-head-end flex shrink-0 items-center gap-3${actionsClassName ? ` ${actionsClassName}` : ''}`}>
            {searchPlacement === 'end' && actions}
            {search && (
              <button
                ref={toggleRef}
                type="button"
                className="page-head-search-toggle chrome-dark-controls"
                aria-label={search.label}
                aria-pressed={searchOpen}
                data-testid={`${search.testId}-toggle`}
                onClick={() => {
                  if (!searchOpen) {
                    setUserOpened(true);
                    return;
                  }
                  search.onChange('');
                  setUserOpened(false);
                }}
              >
                <Search size={16} aria-hidden="true" />
              </button>
            )}
            {searchPlacement === 'start' && actions}
          </div>
        )}
      </div>
    </header>
  );
}
