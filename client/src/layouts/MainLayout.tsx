import { Suspense, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import { Menu } from 'lucide-react';
import { SidebarNav } from '../components/sidebar/SidebarNav';
import { DiagnosticsBanner } from '../components/common/DiagnosticsBanner';
import { RouteFallback } from '../components/common/RouteFallback';
import { SceneBackdrop } from '../components/common/SceneBackdrop';
import { CommandCenter } from '../components/command/CommandCenter';
import { useExternalInbox } from '../hooks/useExternalInbox';
import { useTriageCounts } from '../hooks/useTriage';
import { countDueItems, useRemindersDue } from '../hooks/useReminders';
import { reminderProblems } from '../pages/inbox/reminderProblems';
import { useIsPhoneViewport } from '../hooks/useIsCompactViewport';
import { useDensity } from '../hooks/useDensity';
import { useListKeyboardNav } from '../hooks/useListKeyboardNav';
import { useKeyboardViewportFit } from '../hooks/useKeyboardViewportFit';
import {
  MobileTopBarSlotProvider,
  MobileTopBarSlotTarget,
} from '../components/external/MobileTopBarSlot';

export function MainLayout() {
  const { data: inbox = [] } = useExternalInbox();
  const { data: triageCounts } = useTriageCounts();
  const isPhone = useIsPhoneViewport();
  // Soft keyboard (touch): size the shell to the visible viewport — see the hook.
  useKeyboardViewportFit();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  // A21 (FR-01.65): density applies app-wide (data-density) — the list
  // surfaces opt in via `.density-surface`. ONE global j/k list-nav (scoped to
  // the content region, fence-guarded) drives whichever list surface is
  // mounted; rows opt in with `data-nav-item`. No per-page binder needed.
  const { density } = useDensity();
  const contentRef = useRef<HTMLElement | null>(null);
  useListKeyboardNav({ containerRef: contentRef, itemSelector: '[data-nav-item]' });

  // Close the drawer on route change (AC-2). Radix handles Escape / scrim /
  // focus-trap / scroll-lock / focus-restore via Dialog.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // The alert: waiting entries PLUS due reminders and expired parked triage (reminders-webui W3).
  const { data: due, isError: dueFailed } = useRemindersDue();
  const dueReminders = countDueItems(due?.projects);
  const inboxCount = inbox.length + dueReminders;
  // Something could not be read: the count is then only what WAS read, so the badge says so too.
  const inboxProblem = reminderProblems(due?.projects, dueFailed).cannotRead;
  const triageCount = triageCounts?.total ?? 0;

  return (
    <MobileTopBarSlotProvider>
    {/* A21 (FR-01.65): the keyboard layer — command palette (Ctrl/⌘+K) + the
        `?` cheat-sheet, mounted ONCE. Renders only portalled dialogs (invisible
        when closed) so it moves no existing route's visual baseline. */}
    <CommandCenter />
    <div className="app-shell flex h-[100dvh] overflow-hidden">
      {isPhone ? (
        <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 [overscroll-behavior:contain]" />
            <Dialog.Content
              data-testid="mobile-nav-drawer"
              aria-label="Navigation"
              className="fixed inset-y-0 left-0 z-50 flex h-[100dvh] w-[260px] max-w-[85vw] flex-col shadow-2xl outline-none"
            >
              <Dialog.Title className="sr-only">Navigation</Dialog.Title>
              <SidebarNav
                drawer
                inboxCount={inboxCount}
                inboxProblem={inboxProblem}
                triageCount={triageCount}
                onNavigate={() => setDrawerOpen(false)}
              />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : (
        <SidebarNav inboxCount={inboxCount} inboxProblem={inboxProblem} triageCount={triageCount} />
      )}
      <main
        ref={contentRef}
        data-density={density}
        className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[var(--color-background)]"
      >
        {isPhone ? (
          <div
            data-testid="mobile-topbar"
            className="flex shrink-0 items-center gap-2 bg-[var(--color-sidebar-bg)] pl-1 [padding-top:env(safe-area-inset-top)]"
          >
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation"
              data-testid="mobile-nav-trigger"
              className="flex h-11 w-11 items-center justify-center rounded-md text-white hover:bg-white/10"
            >
              <Menu size={22} />
            </button>
            <span className="text-[15px] font-bold text-white">Shipwright</span>
            {/* Page-injected content (Task Board portals its project dropdown
                here on phones — iterate-2026-06-15 AC-1). Empty on other
                routes. min-w-0 lets the dropdown truncate instead of pushing
                the bar wider than the viewport on narrow phones. The bar's
                own right edge used to stop at 4px (pr-1) while PageHead /
                .page-container / .board-container below it all share the
                SAME unconditional 32px (pr-8) right gutter at every
                viewport — the dropdown's right edge and "+New"'s right edge
                landed on two different lines instead of one shared gutter
                (iterate-2026-08-13-mission-mobile-visual). This element is
                the sole right-padding owner for the bar — the outer row
                above carries none, so there is exactly one 32px source. */}
            <MobileTopBarSlotTarget className="flex min-w-0 flex-1 items-center justify-end pr-8" />
          </div>
        ) : null}
        <DiagnosticsBanner />
        {/* Weather-Deck scene layer (A03, FR-01.48): one signature backdrop on
            every route. The photo plate is frozen; `.scene-fore` is the scroller
            and keeps the `main-scroll-container` contract.
            padding-bottom env(safe-area-inset-bottom): the page was clipped at
            the bottom on devices with a bottom inset (iPad home-indicator /
            Safari bottom bar) because only the phone path reserved it. Applied
            app-wide here; a no-op (0px) on desktop. (tablet-view-polish AC-3)

            NO `scrollbar-gutter: stable` here — deliberately, and it must not
            come back (iterate-2026-07-21-mac-titlebar-right-clip). A stable
            gutter subtracts a scrollbar-wide strip from the RIGHT of the
            scrollport, and both title bars (`.page-head`, `.mc-top`) render
            INSIDE it while `.scene-bg` spans the full `.screen` — so every bar
            stopped short and the photo showed through the strip. It reserved the
            NATIVE 15px, not the 6px the app draws: `scrollbar-width: thin` is set
            on `html, body` (index.css) and does NOT inherit.
            PR #8 added it to stop a cross-route width "spring"; that reason is
            spent — every route now bounds its own scroll below the bar, so the
            shell scroller never scrolls and there is nothing left to spring.
            Ratchets: `src/test/shell-scroll-invariant.test.ts` (source) +
            `e2e/flows/title-bar-full-bleed.spec.ts` (real geometry). */}
        <SceneBackdrop className="[overscroll-behavior:contain] [padding-bottom:env(safe-area-inset-bottom)]">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </SceneBackdrop>
      </main>
    </div>
    </MobileTopBarSlotProvider>
  );
}
