/*
 * TabBar — the phone navigation (compact width, FR-01.38).
 *
 * A layout ROW at the bottom of <main>, never an overlay: the page scroller
 * above it ends where the bar starts, so nothing can hide behind it.
 */
import { FolderOpen, Inbox, LayoutDashboard, MoreHorizontal, Triangle, MessagesSquare, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import { useConnection } from "../../hooks/useOnline";
import { InboxBadge } from "../sidebar/InboxBadge";
import { TriageBadge } from "../sidebar/TriageBadge";
import { useNavEligibility } from "./useNavEligibility";

interface Tab {
  to: string;
  label: string;
  icon: LucideIcon;
  active: (path: string) => boolean;
  badge?: ReactNode;
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

interface Props {
  inboxCount: number;
  inboxProblem?: boolean;
  triageCount: number;
}

export function TabBar({ inboxCount, inboxProblem = false, triageCount }: Props) {
  const { pathname } = useLocation();
  const { showTriage, showOrg } = useNavEligibility();
  // No server: the number and the "!" would be stale or wrong; the banner above already says what is going on.
  const away = useConnection() !== "online";
  const tabs: Tab[] = [
    { to: "/", label: "Board", icon: LayoutDashboard, active: (p) => p === "/" },
    ...(showOrg ? [{ to: "/chat", label: "Chat", icon: MessagesSquare, active: (p: string) => under(p, "/chat") }] : []),
    {
      to: "/inbox",
      label: "Inbox",
      icon: Inbox,
      active: (p) => under(p, "/inbox"),
      badge: <InboxBadge count={away ? 0 : inboxCount} problem={!away && inboxProblem} />,
    },
    ...(showTriage
      ? [{ to: "/triage", label: "Triage", icon: Triangle, active: (p: string) => under(p, "/triage"), badge: <TriageBadge count={triageCount} /> }]
      : []),
    ...(!showOrg ? [{ to: "/projects", label: "Projects", icon: FolderOpen, active: (p: string) => under(p, "/projects") }] : []),
    {
      to: "/more",
      label: "More",
      icon: MoreHorizontal,
      active: (p) => ["/more", "/org", "/diagnostics", "/settings", ...(showOrg ? ["/projects"] : [])].some((b) => under(p, b)),
    },
  ];

  return (
    <nav aria-label="Primary" data-testid="tab-bar" className="tab-bar shell-focus">
      {tabs.map(({ to, label, icon: Icon, active, badge }) => (
        <Link key={to} to={to} className="tab-bar-item" aria-current={active(pathname) ? "page" : undefined}>
          <span className="tab-bar-icon">
            <Icon size={22} aria-hidden="true" />
            {badge ? <span className="tab-bar-badge">{badge}</span> : null}
          </span>
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
