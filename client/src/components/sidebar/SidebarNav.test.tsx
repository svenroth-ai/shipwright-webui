import type { ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SidebarNav, SIDEBAR_COLLAPSED_STORAGE_KEY } from './SidebarNav';
import { RAIL_EXPANDED_SESSION_KEY } from './useRailState';
import { installViewport } from '../../test/viewport';

// FR-01.71 Org-presence coverage lives in SidebarNav.org-presence.test.tsx
// (split out to stay under the 300-line file-size convention).

// Section 02 (iterate 3) — SidebarNav now renders SidebarProjectList, which
// uses TanStack Query via useProjects. Every test must wrap the tree in a
// fresh QueryClientProvider so the hook doesn't throw "No QueryClient set".
function makeWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

function renderWithRouter(initialEntries = ['/']) {
  const Wrapper = makeWrapper();
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={initialEntries}>
        <SidebarNav inboxCount={0} triageCount={0} />
      </MemoryRouter>
    </Wrapper>,
  );
}

// @covers FR-01.38
describe('SidebarNav', () => {
  beforeEach(() => {
    // Default: wide viewport
    Object.defineProperty(window, 'innerWidth', { value: 1024, writable: true });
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
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renders all 4 nav items', () => {
    renderWithRouter();
    expect(screen.getByText('Task Board')).toBeInTheDocument();
    expect(screen.getByText('Projects')).toBeInTheDocument();
    expect(screen.getByText('Inbox')).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  // ── AC2 (A05): anthracite brand — the real logo, the "COMMAND" tag gone. ──
  it('renders the real ship logo at 25px, NOT a text wordmark', () => {
    renderWithRouter();
    const logo = screen.getByAltText('Shipwright') as HTMLImageElement;
    expect(logo.tagName).toBe('IMG');
    expect(logo.getAttribute('src')).toBe('/shipwright-logo-white.png');
    // 25px height via the h-[25px] utility (Fable-B5 brand mark).
    expect(logo.className).toContain('h-[25px]');
  });

  it('has NO "COMMAND" brand-tag element (Fable B5 2.90:1 fixed by deletion)', () => {
    const { container } = renderWithRouter();
    expect(screen.queryByTestId('brand-tag')).toBeNull();
    // Belt-and-braces: the literal wordmark text must not resurface either.
    expect(container.textContent).not.toMatch(/COMMAND/);
  });

  it('highlights active item for root route with the teal-tint ground + rail (A05)', () => {
    renderWithRouter(['/']);
    const taskBoardLink = screen.getByText('Task Board').closest('a');
    // A05: active nav is teal-tint ground + a 3px teal `before:` rail, not the
    // former neutral bg-white/[0.12].
    expect(taskBoardLink?.className).toContain('bg-[var(--nav-active-bg)]');
    expect(taskBoardLink?.className).toContain('before:bg-[var(--nav-active-rail)]');
  });

  it('highlights active item for inbox route', () => {
    renderWithRouter(['/inbox']);
    const inboxLink = screen.getByText('Inbox').closest('a');
    expect(inboxLink?.className).toContain('bg-[var(--nav-active-bg)]');
  });

  it('shows inbox badge when count > 0', () => {
    const Wrapper = makeWrapper();
    render(
      <Wrapper>
        <MemoryRouter>
          <SidebarNav inboxCount={3} triageCount={0} />
        </MemoryRouter>
      </Wrapper>,
    );
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('desktop: defaults to expanded, with a collapse control available', () => {
    // matchMedia matches=false (from beforeEach) ⇒ not compact ⇒ desktop rail,
    // driven by the persisted preference — default expanded, toggle present.
    renderWithRouter();
    expect(screen.getByAltText('Shipwright')).toBeInTheDocument();
    expect(screen.getByText('Task Board').className).not.toMatch(/sr-only/);
    expect(
      screen.getByRole('button', { name: /collapse sidebar/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /expand sidebar/i })).toBeNull();
  });

  it('desktop: collapsing shows icons only and persists the choice to localStorage', () => {
    renderWithRouter();
    fireEvent.click(screen.getByRole('button', { name: /collapse sidebar/i }));

    // Icons-only: label goes sr-only, expand affordance replaces collapse.
    expect(screen.getByText('Task Board').className).toMatch(/sr-only/);
    expect(
      screen.getByRole('button', { name: /expand sidebar/i }),
    ).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)!)).toBe(true);
  });

  it('desktop: restores a persisted collapsed preference on next load', () => {
    localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, JSON.stringify(true));
    renderWithRouter();
    expect(screen.getByText('Task Board').className).toMatch(/sr-only/);
    expect(
      screen.getByRole('button', { name: /expand sidebar/i }),
    ).toBeInTheDocument();
  });

  it('desktop: expanding back clears the icons-only rail and updates storage', () => {
    localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, JSON.stringify(true));
    renderWithRouter();
    fireEvent.click(screen.getByRole('button', { name: /expand sidebar/i }));
    expect(screen.getByText('Task Board').className).not.toMatch(/sr-only/);
    expect(JSON.parse(localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)!)).toBe(false);
  });

  it.each([
    ['tablet width, mouse', { width: 820 }],
    ['tablet width, touch', { width: 820, touch: true }],
    ['wide touch device', { width: 1440, touch: true }],
  ])('%s: icon rail by default; the choice is kept for the session, not on disk', (_name, viewport) => {
    const restore = installViewport(viewport);
    try {
      const first = renderWithRouter();
      expect(screen.getByText('Task Board').className).toMatch(/sr-only/);
      fireEvent.click(screen.getByRole('button', { name: /expand sidebar/i }));
      expect(screen.getByText('Task Board').className).not.toMatch(/sr-only/);
      expect(sessionStorage.getItem(RAIL_EXPANDED_SESSION_KEY)).toBe('true');
      expect(localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBeNull();
      first.unmount();
      renderWithRouter();
      expect(screen.getByText('Task Board').className).not.toMatch(/sr-only/);
      // An expanded rail can always be collapsed again.
      fireEvent.click(screen.getByRole('button', { name: /collapse sidebar/i }));
      expect(screen.getByText('Task Board').className).toMatch(/sr-only/);
    } finally {
      restore();
    }
  });

  it('lists Org directly after Projects', () => {
    renderWithRouter();
    const links = screen.getByRole('navigation', { name: 'Primary' }).querySelectorAll('a');
    const hrefs = Array.from(links, (a) => a.getAttribute('href'));
    expect(hrefs.indexOf('/org')).toBe(hrefs.indexOf('/projects') + 1);
  });
});
