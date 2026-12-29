import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { ReactNode } from 'react';
import { router } from './router';
import { RouteError } from './components/common/RouteError';
import { getNavDestinations } from './lib/navDestinations';

afterEach(() => vi.restoreAllMocks());

interface R {
  path?: string;
  index?: boolean;
  handle?: unknown;
  errorElement?: unknown;
  children?: R[];
}
const root = (router.routes as R[]).find((r) => r.path === '/')!;

describe('router (lazy screens)', () => {
  // @covers FR-01.38
  it('keeps the palette list and its approved order', () => {
    expect(getNavDestinations().map((d) => [d.label, d.path])).toEqual([
      ['Task Board', '/'],
      ['Projects', '/projects'],
      ['Chat', '/chat'],
      ['Inbox', '/inbox'],
      ['Triage', '/triage'],
      ['Org', '/org'],
      ['Settings', '/settings'],
      ['Diagnostics', '/diagnostics'],
    ]);
  });

  // @covers FR-01.38
  it('every shell child carries an error element so the navigation survives a failed screen', () => {
    expect(root.children!.length).toBeGreaterThan(10);
    for (const child of root.children!) expect(child.errorElement, child.path ?? 'index').toBeTruthy();
  });

  // @covers FR-01.38
  it('a crash in the shell itself lands on the app error screen', () => {
    const errorElement = root.errorElement as ReactNode & { type: unknown };
    expect(errorElement.type).toBe(RouteError);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Crash = () => {
      throw new Error('shell broke');
    };
    const memory = createMemoryRouter([{ path: '/', element: <Crash />, errorElement }]);
    render(<RouterProvider router={memory} />);
    expect(screen.getByTestId('route-error').textContent).toContain('This screen ran into an error.');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  // @covers FR-01.38
  it('has a page of its own for one settings card', () => {
    expect(root.children!.map((c) => c.path)).toContain('settings/:section');
  });

  // @covers FR-01.38
  it('/preview has its own error element', () => {
    const preview = (router.routes as R[]).find((r) => r.path === '/preview')!;
    expect(preview.errorElement).toBeTruthy();
  });

  // @covers FR-01.38
  it('still exposes every previous path', () => {
    const paths = root.children!.map((c) => (c.index ? '' : c.path));
    for (const p of ['', 'first-contact', 'wizard', 'wizard/:door', 'tasks/:taskId', 'projects', 'projects/:projectId/log', 'inbox', 'triage', 'org', 'org/new-lead', 'org/inventory', 'org/assistants/:assistantId', 'settings', 'diagnostics']) {
      expect(paths).toContain(p);
    }
  });
});
