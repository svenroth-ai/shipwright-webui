/*
 * NavList — the phone's list of destinations (More page, Settings groups): one
 * white card, hairline rows with icon, name, a short second line and a chevron.
 * A row is a link (`to`) or a button (`onClick`). The row's accessible name is its
 * whole visible text (WCAG 2.5.3, label in name).
 */
import { ChevronRight, type LucideIcon } from "lucide-react";
import { type ReactNode } from "react";
import { Link } from "react-router-dom";

export interface NavListItem {
  id: string;
  label: string;
  icon: LucideIcon;
  meta?: ReactNode;
  /** A short mark before the chevron, e.g. a warning pill. */
  mark?: ReactNode;
  to?: string;
  /** Router state handed to the target (see PageBack). */
  state?: unknown;
  replace?: boolean;
  onClick?: () => void;
}

export function NavList({ items, label }: { items: NavListItem[]; label?: string }) {
  return (
    <ul className="card more-list" aria-label={label}>
      {items.map((item) => {
        const { icon: Icon } = item;
        const body = (
          <>
            <span className="more-row-icon">
              <Icon size={20} aria-hidden="true" />
            </span>
            <span className="more-row-text">
              <span>{item.label}</span>
              {item.meta && (
                <span className="more-row-meta">
                  {item.meta}
                </span>
              )}
            </span>
            {item.mark && <span>{item.mark}</span>}
            <ChevronRight size={18} aria-hidden="true" />
          </>
        );
        return (
          <li key={item.id}>
            {item.to ? (
              <Link to={item.to} state={item.state} replace={item.replace} className="more-row" data-testid={`nav-row-${item.id}`}>
                {body}
              </Link>
            ) : (
              <button type="button" className="more-row" onClick={item.onClick} data-testid={`nav-row-${item.id}`}>
                {body}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
