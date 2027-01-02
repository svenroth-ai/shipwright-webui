import { Suspense, useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { SidebarNav } from '../components/sidebar/SidebarNav';
import { TabBar } from '../components/shell/TabBar';
import { DiagnosticsBanner } from '../components/common/DiagnosticsBanner';
import { OfflineBanner } from '../components/common/OfflineBanner';
import { RouteFallback } from '../components/common/RouteFallback';
import { SceneBackdrop } from '../components/common/SceneBackdrop';
import { IconTooltipLayer } from '../components/common/IconTooltip';
import { ToastRegion } from '../components/common/ToastRegion';
import { SwReopenHost } from '../components/external/SwReopenHost';
import { CommandCenter } from '../components/command/CommandCenter';
import { useExternalInbox } from '../hooks/useExternalInbox';
import { useTriageCounts } from '../hooks/useTriage';
import { countDueItems, useRemindersDue } from '../hooks/useReminders';
import { reminderProblems } from '../pages/inbox/reminderProblems';
import { useInputMode, useWidthClass } from '../hooks/useWidthClass';
import { useDensity } from '../hooks/useDensity';
import { useListKeyboardNav } from '../hooks/useListKeyboardNav';
import { useKeyboardViewportFit } from '../hooks/useKeyboardViewportFit';
import { useRouteEnterMotion } from '../hooks/useRouteEnterMotion';
import { useInputModality } from '../hooks/useInputModality';
import { screenClass } from '../lib/tabletScope';

export function MainLayout() {
  const { data: inbox = [] } = useExternalInbox();
  const { data: triageCounts } = useTriageCounts();
  const width = useWidthClass();
  const input = useInputMode();
  const isPhone = width === 'compact';
  // CSS reads the width class and input mode from <html> (styles/shell.css).
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.width = width;
    root.dataset.input = input;
    // a phone held sideways is not a tablet; a foldable can change screen with width class and input unchanged
    const writeScreen = () => { root.dataset.screen = screenClass(window.screen); };
    writeScreen();
    window.addEventListener('resize', writeScreen);
    window.screen.orientation?.addEventListener?.('change', writeScreen);
    return () => {
      window.removeEventListener('resize', writeScreen);
      window.screen.orientation?.removeEventListener?.('change', writeScreen);
    };
  }, [width, input]);
  // Soft keyboard (touch): size the shell to the visible viewport — see the hook.
  useKeyboardViewportFit();
  useInputModality();
  const location = useLocation();
  // A task is a pushed screen on a phone: it has its own back arrow and needs the height.
  const showTabBar = isPhone && !location.pathname.startsWith('/tasks/') && !location.pathname.startsWith('/chat/');
  const chatOwnsBottomInset = !showTabBar && (location.pathname === '/chat' || location.pathname.startsWith('/chat/'));
  // A21 (FR-01.65): density applies app-wide (data-density) — the list
  // surfaces opt in via `.density-surface`. ONE global j/k list-nav (scoped to
  // the content region, fence-guarded) drives whichever list surface is
  // mounted; rows opt in with `data-nav-item`. No per-page binder needed.
  const { density } = useDensity();
  const contentRef = useRef<HTMLElement | null>(null);
  // FR-01.64: the one page transition - phone, into / out of a pushed screen; none under reduced motion.
  useRouteEnterMotion(location.pathname, isPhone, () => contentRef.current?.querySelector<HTMLElement>('.scene-fore') ?? null);
  useListKeyboardNav({ containerRef: contentRef, itemSelector: '[data-nav-item]' });

  // The alert: waiting entries PLUS due reminders and expired parked triage (reminders-webui W3).
  const { data: due, isError: dueFailed } = useRemindersDue();
  const dueReminders = countDueItems(due?.projects);
  const inboxCount = inbox.length + dueReminders;
  // Something could not be read: the count is then only what WAS read, so the badge says so too.
  const inboxProblem = reminderProblems(due?.projects, dueFailed).cannotRead;
  const triageCount = triageCounts?.total ?? 0;

  return (
    <>
    {/* A21 (FR-01.65): the keyboard layer — command palette (Ctrl/⌘+K) + the
        `?` cheat-sheet, mounted ONCE. Renders only portalled dialogs (invisible
        when closed) so it moves no existing route's visual baseline. */}
    <CommandCenter />
    <div className="app-shell flex h-[100dvh] overflow-hidden">
      {!isPhone && (
        <SidebarNav inboxCount={inboxCount} inboxProblem={inboxProblem} triageCount={triageCount} />
      )}
      <main
        ref={contentRef}
        data-density={density}
        className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[var(--color-background)]"
      >
        <OfflineBanner />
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
        <SceneBackdrop className={`[overscroll-behavior:contain]${showTabBar ? '' : chatOwnsBottomInset ? ' assistant-chat-safe-area' : ' [padding-bottom:env(safe-area-inset-bottom)]'}`}>
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </SceneBackdrop>
        {showTabBar && (
          <TabBar inboxCount={inboxCount} inboxProblem={inboxProblem} triageCount={triageCount} />
        )}
      </main>
    </div>
    <ToastRegion />
    <SwReopenHost />
    <IconTooltipLayer />
    </>
  );
}
