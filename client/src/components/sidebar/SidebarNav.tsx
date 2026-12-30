import { LayoutDashboard, FolderOpen, Inbox, Settings, Menu, Activity, Triangle, Users, PanelLeftClose, Search, MessagesSquare } from 'lucide-react';
import { SidebarNavItem } from './SidebarNavItem';
import { InboxBadge } from './InboxBadge';
import { useConnection } from '../../hooks/useOnline';
import { TriageBadge } from './TriageBadge';
import { useRailState } from './useRailState';
import { useNavEligibility } from '../shell/useNavEligibility';
import { formatChord } from '../../lib/formatChord';
import { openCommandPalette } from '../../lib/paletteBus';

export { SIDEBAR_COLLAPSED_STORAGE_KEY } from './useRailState';

interface SidebarNavProps {
  inboxCount: number;
  /** Some reminders could not be read (shows a "!" on the Inbox badge). */
  inboxProblem?: boolean;
  triageCount: number;
}

/**
 * The inline sidebar / icon rail (medium and expanded widths). Phones get the
 * bottom tab bar instead (components/shell/TabBar).
 */
export function SidebarNav({ inboxCount, inboxProblem = false, triageCount }: SidebarNavProps) {
  const [railed, setCollapsed] = useRailState();
  const { showOrg, showTriage } = useNavEligibility();
  // No server: the number and the "!" would be stale or wrong; the banner above already says what is going on.
  const away = useConnection() !== 'online';

  const body = (
    <>
      {/* Brand */}
      <div className={`flex items-center gap-2 py-5 pb-6 ${railed ? 'justify-center px-2' : 'px-4'}`}>
        {railed ? (
          <button
            onClick={() => setCollapsed(false)}
            className="p-1 rounded hover:bg-white/10 pointer-coarse:flex pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] pointer-coarse:items-center pointer-coarse:justify-center"
            aria-label="Expand sidebar"
          >
            <Menu size={20} className="text-white" />
          </button>
        ) : (
          <>
            {/* A05: the real ship's-wheel + wordmark logo (white-on-transparent)
                at 25px height, replacing the hand-drawn SVG + "Shipwright" text.
                There is no "COMMAND" brand-tag element (Fable B5's 2.90:1 failure
                is fixed by the badge not existing) — brand-tag.test.tsx asserts it. */}
            <img
              src="/shipwright-logo-white.png"
              alt="Shipwright"
              className="h-[25px] w-auto shrink-0"
              data-testid="sidebar-brand-logo"
            />
            {/* The collapse-back affordance: an expanded rail must always be
                collapsible again (tablet-view-polish AC-1). */}
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="ml-auto p-1 rounded hover:bg-white/10 pointer-coarse:flex pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] pointer-coarse:items-center pointer-coarse:justify-center"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose size={18} className="text-white" />
            </button>
          </>
        )}
      </div>

      {/* Nav items — `flex-1 overflow-y-auto min-h-0` (CLAUDE.md rule 27) so
          THIS list scrolls internally when it outgrows the available height,
          instead of pushing Settings below the fold with no way to reach it
          (iterate-2026-09-06-tablet-ipad-ux-pass: "Settings wird
          abgeschnitten" on iPad — the rail's fixed `h-screen` plus a plain
          `flex-1` spacer had no scroll owner at all once Triage/Org/
          Diagnostics grew the list past a short tablet viewport's height).
          With room to spare this behaves exactly like the old spacer: the
          items stack at the top and the unused flex-1 space is simply blank
          below them, inside `<nav>` rather than in a sibling div. */}
      <nav aria-label="Primary" className={`sb-on-dark flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-2 [&>*]:shrink-0 ${railed ? 'px-2' : 'px-3'}`}>
        {/* "Jump to": a field-like button above the list that opens the command palette
            (prototype .nav__jump). Not in the icon rail. */}
        {!railed && (
          <button type="button" className="nav-jump" onClick={(e) => {
              // Safari leaves a clicked button unfocused: focus it so the palette gives focus back to it on close.
              e.currentTarget.focus();
              openCommandPalette();
            }} data-testid="sidebar-jump-to" aria-haspopup="dialog">
            <Search size={16} aria-hidden="true" />
            <span className="nav-jump-label">Jump to</span>
            <kbd>{formatChord({ mod: true, key: 'K' })}</kbd>
          </button>
        )}
        <SidebarNavItem icon={LayoutDashboard} label="Task Board" short="Board" to="/" collapsed={railed} />
        {showOrg && <SidebarNavItem icon={MessagesSquare} label="Chat" to="/chat" collapsed={railed} />}
        <SidebarNavItem icon={FolderOpen} label="Projects" to="/projects" collapsed={railed} />
        {showOrg && (
          <SidebarNavItem icon={Users} label="Org" to="/org" collapsed={railed} />
        )}
        <SidebarNavItem
          icon={Inbox}
          label="Inbox"
          to="/inbox"
          badge={<InboxBadge count={away ? 0 : inboxCount} problem={!away && inboxProblem} />}
          collapsed={railed}
        />
        {showTriage && (
          <SidebarNavItem
            icon={Triangle}
            label="Triage"
            to="/triage"
            badge={<TriageBadge count={triageCount} />}
            collapsed={railed}
          />
        )}
        <SidebarNavItem icon={Activity} label="Diagnostics" to="/diagnostics" collapsed={railed} />
      </nav>

      {/* Bottom: Settings */}
      <div className={`border-t border-white/10 py-3 ${railed ? 'px-2' : 'px-3'}`}>
        <SidebarNavItem icon={Settings} label="Settings" to="/settings" collapsed={railed} />
      </div>
    </>
  );

  return (
    <aside
      aria-label="Sidebar"
      data-testid="sidebar-inline"
      data-railed={railed}
      className={`shell-focus ${
        railed ? 'w-[60px] min-w-[60px]' : 'w-[224px] min-w-[224px]'
      } h-full bg-[var(--color-sidebar-bg)] flex flex-col border-r border-white/[0.07] transition-[width] duration-200`}
    >
      {body}
    </aside>
  );
}
