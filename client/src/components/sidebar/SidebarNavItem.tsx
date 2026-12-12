import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useMatch } from 'react-router-dom';

interface SidebarNavItemProps {
  icon: LucideIcon;
  label: string;
  /** Name under the icon on a touch rail, when `label` is too long for it. */
  short?: string;
  to: string;
  badge?: ReactNode;
  collapsed?: boolean;
}

export function SidebarNavItem({ icon: Icon, label, short, to, badge, collapsed }: SidebarNavItemProps) {
  const match = useMatch({ path: to, end: to === '/' });
  const task = useMatch('/tasks/:taskId/*');
  const isActive = !!match || (to === '/' && !!task);
  return (
    <Link
      to={to}
      aria-current={isActive ? 'page' : undefined}
      className={
        // Active nav (A05): teal-tint ground, white label, teal icon, and a 3px
        // teal left rail (the `before:` pseudo — inset 6px top/bottom, radius
        // 0 3px 3px 0), exactly as the prototype's `.nav-item.active` /
        // `.nav-item.active::before`. Colours come from tokens so the
        // no-hardcoded-colors guard stays green.
        // 14px/500 nav items (prototype .nav-item): text-sm + font-medium.
        `sw-rail-item relative flex items-center gap-[10px] py-[9px] pointer-coarse:min-h-[44px] ${collapsed ? 'justify-center px-0' : 'px-3'} rounded-lg text-sm font-medium transition-colors ${
          isActive
            ? "bg-[var(--nav-active-bg)] text-white [&_svg]:text-[var(--nav-active-rail)] before:absolute before:left-0 before:top-[6px] before:bottom-[6px] before:w-[3px] before:rounded-[0_3px_3px_0] before:bg-[var(--nav-active-rail)] before:content-['']"
            : 'text-white/[0.66] hover:bg-white/[0.06] hover:text-white'
        }`
      }
    >
      {/* In the 60px rail (collapsed) the inline badge after the sr-only label
          overflowed past the rail edge and was clipped ("open items" count cut
          off). Overlay it on the icon's top-right instead so it stays inside
          the rail (iterate-2026-06-15 AC-6). Expanded / drawer keep it inline. */}
      <span className="sw-rail-icon relative shrink-0">
        <Icon size={18} />
        {collapsed && badge && (
          <span
            data-testid="sidebar-nav-badge-overlay"
            className="absolute -right-2 -top-2"
          >
            {badge}
          </span>
        )}
      </span>
      <span className={collapsed ? 'sr-only' : 'font-medium flex-1'}>
        {label}
      </span>
      {collapsed && (
        <span className="sw-rail-label" aria-hidden="true">
          {short ?? label}
        </span>
      )}
      {!collapsed && badge}
    </Link>
  );
}
