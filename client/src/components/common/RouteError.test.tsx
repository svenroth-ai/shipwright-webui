import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { RouteError } from './RouteError';

afterEach(() => vi.restoreAllMocks());

function renderWithError(error: unknown) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const Thrower = () => {
    throw error;
  };
  const router = createMemoryRouter([{ path: '/', element: <Thrower />, errorElement: <RouteError /> }]);
  return render(<RouterProvider router={router} />);
}

describe('RouteError', () => {
  // @covers FR-01.38
  it('chunk-load failure: load sentence, collapsed details with the message, Reload on the button class', () => {
    renderWithError(new TypeError('Failed to fetch dynamically imported module: http://x/a.js'));
    const root = screen.getByTestId('route-error');
    expect(root.getAttribute('role')).toBe('alert');
    expect(root.textContent).toContain('This screen could not be loaded. Reload to try again.');
    const details = screen.getByTestId('route-error-detail') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('Failed to fetch dynamically imported module');
    expect(screen.getByRole('button', { name: 'Reload' }).className).toContain('btn-primary');
  });

  // @covers FR-01.38
  it('any other error: the "ran into an error" sentence', () => {
    renderWithError(new Error('boom in render'));
    const root = screen.getByTestId('route-error');
    expect(root.textContent).toContain('This screen ran into an error. Reload to try again.');
    expect(root.textContent).not.toContain('could not be loaded');
    expect(screen.getByTestId('route-error-detail').textContent).toContain('boom in render');
  });

  // @covers FR-01.38
  it('an error without a message shows no details block', () => {
    renderWithError({});
    expect(screen.queryByTestId('route-error-detail')).toBeNull();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });
});
