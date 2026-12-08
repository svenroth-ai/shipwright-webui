/*
 * NavList — the phone's list of destinations (More page, Settings groups): one
 * white card, hairline rows with icon, name, a short second line and a chevron.
 * A row is a link (`to`) or a button (`onClick`). The name alone is the row's
 * accessible name; the second line and the mark describe it.
 */
import { ChevronRight, type LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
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
  onClick?: () => void;
}

export function NavList({ items, label }: { items: NavListItem[]; label?: string }) {
  const base = useId();
  return (
    <ul className="card more-list" aria-label={label}>
      {items.map((item) => {
        const { icon: Icon } = item;
        const ids = { label: `${base}${item.id}-l`, meta: `${base}${item.id}-m`, mark: `${base}${item.id}-k` };
        const described = [item.meta ? ids.meta : null, item.mark ? ids.mark : null].filter(Boolean).join(" ");
        const a11y = { "aria-labelledby": ids.label, "aria-describedby": described || undefined };
        const body = (
          <>
            <span className="more-row-icon">
              <Icon size={20} aria-hidden="true" />
            </span>
            <span className="more-row-text">
              <span id={ids.label}>{item.label}</span>
              {item.meta && (
                <span id={ids.meta} className="more-row-meta">
                  {item.meta}
                </span>
              )}
            </span>
            {item.mark && <span id={ids.mark}>{item.mark}</span>}
            <ChevronRight size={18} aria-hidden="true" />
          </>
        );
        return (
          <li key={item.id}>
            {item.to ? (
              <Link to={item.to} state={item.state} className="more-row" data-testid={`nav-row-${item.id}`} {...a11y}>
                {body}
              </Link>
            ) : (
              <button type="button" className="more-row" onClick={item.onClick} data-testid={`nav-row-${item.id}`} {...a11y}>
                {body}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
