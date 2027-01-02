import { Suspense } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import RootRoute from './pages/RootRoute';
import { HiddenInStandaloneView } from './components/common/HiddenInStandaloneView';
import { RouteError } from './components/common/RouteError';
import { RouteFallback } from './components/common/RouteFallback';
import { lazyPage } from './lib/lazyPage';

// Each screen's code loads on demand (FR-01.38); MainLayout, RootRoute (board) stay in
// the entry. MainLayout's <Suspense> shows <RouteFallback/> in the content area.
const TaskDetailPage = lazyPage(() => import('./pages/TaskDetailPage'));
const ProjectsPage = lazyPage(() => import('./pages/ProjectsPage'));
const ShipsLogPage = lazyPage(() => import('./pages/ShipsLogPage'));
const InboxPage = lazyPage(() => import('./pages/InboxPage'));
const TriagePage = lazyPage(() => import('./pages/TriagePage'));
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'));
const DiagnosticsPage = lazyPage(() => import('./pages/DiagnosticsPage'));
const OrgPage = lazyPage(() => import('./pages/OrgPage'));
const LeadInventoryPage = lazyPage(() => import('./pages/LeadInventoryPage'));
const AssistantChatPage = lazyPage(() => import('./pages/AssistantChatPage'));
const AssistantPage = lazyPage(() => import('./pages/AssistantPage'));
const AssistantSkillCreatorPage = lazyPage(() => import('./pages/AssistantSkillCreatorPage'));
const OrganizationCreatorPage = lazyPage(() => import('./pages/OrganizationCreatorPage'));
const MorePage = lazyPage(() => import('./pages/MorePage'));
const PreviewPage = lazyPage(() => import('./pages/PreviewPage'));
const IntentWizardPage = lazyPage(() => import('./components/wizard/IntentWizard/IntentWizardPage'));
const FirstContact = lazyPage(() => import('./components/wizard/IntentWizard/FirstContact'));
const AssistantWizardPage = lazyPage(() => import('./components/wizard/AssistantWizard/AssistantWizardPage'));

const withBoundary = (routes: RouteObject[]): RouteObject[] =>
  routes.map((r) => ({ ...r, errorElement: <RouteError /> }));

export const router = createBrowserRouter([
  {
    path: '/',
    element: <MainLayout />,
    // A crash in the shell itself has no child boundary left to catch it.
    errorElement: <RouteError />,
    children: withBoundary([
      // `handle.nav` co-locates the command-palette "Open" label with the route
      // itself (A21, FR-01.65) — lib/navDestinations.ts reads it, so a route
      // removed here vanishes from the palette and a route with no `nav` handle
      // is never a palette destination. `order` fixes the palette group order.
      // FR-01.51 (First Contact hero, iterate-2026-07-23): "/" renders First Contact
      // when the registry is EMPTY (fresh-install state) and the Task Board once a
      // project exists — RootRoute makes that call. Palette "Task Board" still lands
      // here (the handle stays on the index route).
      { index: true, element: <RootRoute />, handle: { nav: { label: 'Task Board', order: 0 } } },
      // First Contact hero — the dedicated first-run screen. Always renders (so it is
      // revisitable + testable without wiping the registry); carries the lighthouse
      // backdrop (SceneBackdrop BACKDROPS['first-contact']), exempt from deck-golden.
      { path: 'first-contact', element: <FirstContact /> },
      // Intent Wizard (A08, FR-01.51) — the guided front door, BEFORE the expert
      // ProjectWizard. /wizard = door picker; /wizard/new|adopt|grade land inside
      // the respective flow at step 1 (AC4). Additive: the expert create stays reachable.
      { path: 'wizard', element: <IntentWizardPage /> },
      { path: 'wizard/:door', element: <IntentWizardPage /> },
      { path: 'tasks/:taskId', element: <TaskDetailPage /> },
      // FR-01.38 — the phone tab bar's "More" tab; no `handle.nav`, it only lists destinations.
      { path: 'more', element: <MorePage /> },
      { path: 'projects', element: <ProjectsPage />, handle: { nav: { label: 'Projects', order: 1 } } },
      // A16 (FR-01.60) — a project's HOME is its Ship's Log. This is the single
      // destination A15's openProjectLog() seam points at (client/src/lib/projectNav.ts).
      { path: 'projects/:projectId/log', element: <HiddenInStandaloneView><ShipsLogPage /></HiddenInStandaloneView> },
      { path: 'inbox', element: <InboxPage />, handle: { nav: { label: 'Inbox', order: 2 } } },
      { path: 'triage', element: <HiddenInStandaloneView><TriagePage /></HiddenInStandaloneView>, handle: { nav: { label: 'Triage', order: 3 } } },
      // FR-01.71 — conditional visibility (useOrgChartPresence) filters this entry
      // at both SidebarNav and CommandCenter's read of getNavDestinations(); see
      // the iterate spec's Design Notes, "Nav presence".
      { path: 'org', element: <OrgPage />, handle: { nav: { label: 'Org', order: 3.5 } } },
      // W14 — the guided lead-setup wizard. Reached from a CTA on OrgPage, not
      // a top-level nav entry: it is a create-flow off Org, not a new section.
      { path: 'org/new-lead', element: <AssistantWizardPage /> },
      // iterate-2026-09-08-lead-inventory-page — a daily-use destination
      // (not a one-time creation flow like org/new-lead), reached from the
      // "Last night" link on OrgPage's header. It carries NO `handle.nav`:
      // navDestinations.test.ts pins the palette/sidebar list to
      // single-segment paths only (`d.path.lastIndexOf('/') === 0`), so a
      // nested `/org/inventory` entry there would need that protected
      // invariant relaxed and a matching sidebar-rail icon designed — a
      // second Design Check this iterate's Tier-2 pass did not run. The
      // header link is this page's real, permanent nav entry.
      { path: 'org/inventory', element: <LeadInventoryPage /> },
      // assistant-sessions WU 14B — one assistant's page, reached from its
      // lead card on the Org page (no `handle.nav`, same reason as above).
      { path: 'org/assistants/:assistantId', element: <AssistantPage /> },
      { path: 'org/creator/:draftId', element: <OrganizationCreatorPage /> },
      { path: 'org/assistants/:assistantId/creator/:draftId', element: <AssistantSkillCreatorPage /> },
      { path: 'chat', element: <AssistantChatPage />, handle: { nav: { label: 'Chat', order: 1.3 } } },
      { path: 'chat/:conversationId', element: <AssistantChatPage /> },
      { path: 'settings', element: <SettingsPage />, handle: { nav: { label: 'Settings', order: 4 } } },
      // FR-01.38 — one Settings card on its own page (phone); wider screens show them all.
      { path: 'settings/:section', element: <SettingsPage /> },
      { path: 'diagnostics', element: <DiagnosticsPage />, handle: { nav: { label: 'Diagnostics', order: 5 } } },
    ]),
  },
  // Full-screen SmartViewer pop-out (AC5) — no MainLayout/sidebar chrome.
  {
    path: '/preview',
    element: (
      <Suspense fallback={<RouteFallback />}>
        <PreviewPage />
      </Suspense>
    ),
    errorElement: <RouteError />,
  },
]);
