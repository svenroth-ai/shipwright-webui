import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MainLayout } from './MainLayout';
import type { InboxItem } from '../lib/externalApi';

function mockViewport(opts: { phone: boolean }) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    // Phone => phone + compact queries match; pointer:coarse left false.
    matches: opts.phone && query.includes('max-width'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

// Mock the inbox hook so we can drive the sidebar badge count deterministically
// (AC-7 — the badge count must include `text_question` items).
vi.mock('../hooks/useExternalInbox', () => ({
  useExternalInbox: vi.fn(),
}));
import { useExternalInbox } from '../hooks/useExternalInbox';
const mockedInbox = vi.mocked(useExternalInbox);

beforeEach(() => {
  mockedInbox.mockReturnValue({
    data: [],
  } as unknown as ReturnType<typeof useExternalInbox>);
  // Mock EventSource for useSSE
  vi.stubGlobal('EventSource', vi.fn().mockImplementation(() => ({
    onopen: null,
    onerror: null,
    onmessage: null,
    close: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  // Mock matchMedia for sidebar
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
});

// @covers FR-01.38
describe('MainLayout', () => {
  it('renders sidebar and outlet content', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <MainLayout />,
          children: [
            { index: true, element: <div>Page Content</div> },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    // A05: the sidebar brand is the real logo <img alt="Shipwright">.
    expect(screen.getByAltText('Shipwright')).toBeInTheDocument();
    expect(screen.getByText('Page Content')).toBeInTheDocument();
  });

  it('sidebar Inbox badge count includes text_question items (AC-7)', () => {
    // One ask_tool + one text_question — the badge must count BOTH (the
    // count is `inbox.length` over the discriminated-union array; there is
    // no kind-specific filter anywhere on the path).
    const items: InboxItem[] = [
      {
        kind: 'ask_tool',
        taskId: 't-1',
        sessionUuid: 's-1',
        taskTitle: 'ask task',
        toolUseId: 'tu-1',
        toolName: 'AskUserQuestion',
        input: {},
        bestEffort: true,
      },
      {
        kind: 'text_question',
        taskId: 't-2',
        sessionUuid: 's-2',
        taskTitle: 'text task',
        questionId: 'q-1',
        questionText: 'How should I proceed?',
        bestEffort: true,
      },
    ];
    mockedInbox.mockReturnValue({
      data: items,
    } as unknown as ReturnType<typeof useExternalInbox>);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <MainLayout />,
          children: [{ index: true, element: <div>Page Content</div> }],
        },
      ],
      { initialEntries: ['/'] },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    // Badge shows "2" — both kinds counted.
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('phone: the bottom tab bar replaces the sidebar, with aria-current on the active tab', () => {
    mockViewport({ phone: true });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <MainLayout />,
          children: [{ index: true, element: <div>Page Content</div> }],
        },
      ],
      { initialEntries: ['/'] },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId('sidebar-inline')).toBeNull();
    const bar = screen.getByRole('navigation', { name: 'Primary' });
    expect(bar).toBe(screen.getByTestId('tab-bar'));
    expect(Array.from(bar.querySelectorAll('a'), (a) => a.getAttribute('href'))).toEqual([
      '/', '/inbox', '/triage', '/projects', '/more',
    ]);
    expect(bar.querySelector('[aria-current="page"]')?.getAttribute('href')).toBe('/');
    expect(document.documentElement.dataset.width).toBe('compact');
    // The bar is a row below the scroller, so the scroller needs no inset of its own.
    expect(screen.getByTestId('main-scroll-container').className).not.toContain('env(safe-area-inset-bottom)');
  });

  it('phone: a task is a pushed screen without the tab bar', () => {
    mockViewport({ phone: true });
    const router = createMemoryRouter(
      [{ path: '/', element: <MainLayout />, children: [{ path: 'tasks/:id', element: <div>Task</div> }] }],
      { initialEntries: ['/tasks/abc'] },
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(screen.queryByTestId('tab-bar')).toBeNull();
  });

  it('desktop/tablet: renders the inline sidebar, no tab bar (up-band guard)', () => {
    mockViewport({ phone: false });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <MainLayout />,
          children: [{ index: true, element: <div>Page Content</div> }],
        },
      ],
      { initialEntries: ['/'] },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId('sidebar-inline')).toBeInTheDocument();
    expect(screen.queryByTestId('tab-bar')).toBeNull();
  });

  it.each([
    { path: "/chat", phone: false, ownsInset: true },
    { path: "/chat/fixture", phone: true, ownsInset: true },
    { path: "/chat", phone: true, ownsInset: false },
  ])("assigns safe-area padding to the opaque chat panes only without a tab bar ($path, phone=$phone)", ({ path, phone, ownsInset }) => {
    mockViewport({ phone });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(
      [{ path: "/", element: <MainLayout />, children: [{ path: "chat/*", element: <div>Chats</div> }] }],
      { initialEntries: [path] },
    );
    render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
    const scroll = screen.getByTestId("main-scroll-container");
    expect(scroll.classList.contains("assistant-chat-safe-area")).toBe(ownsInset);
    expect(scroll.className).not.toContain("env(safe-area-inset-bottom)");
  });
  it('content scroll container reserves the bottom safe-area inset (tablet bottom cut-off — AC-3)', () => {
    // iterate-2026-06-14-tablet-view-polish AC-3: the page was clipped at the
    // bottom on devices with a bottom inset (iPad home-indicator / Safari bar)
    // because only the phone path reserved env(safe-area-inset-bottom). The
    // content scroll container must reserve it for the whole app (no-op on
    // desktop where env() resolves to 0).
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <MainLayout />,
          children: [{ index: true, element: <div>Page Content</div> }],
        },
      ],
      { initialEntries: ['/'] },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const scroll = screen.getByTestId('main-scroll-container');
    expect(scroll.className).toContain('env(safe-area-inset-bottom)');
  });
});
