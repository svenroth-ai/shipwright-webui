import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LazyPart, lazyNamed } from './LazyPart';

const realLocation = window.location;
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  vi.restoreAllMocks();
});

describe('LazyPart', () => {
  // @covers FR-01.38
  it('shows nothing while loading, then the named export', async () => {
    const Part = lazyNamed(() => Promise.resolve({ Dlg: () => <p>dialog</p> }), 'Dlg');
    const { container } = render(
      <LazyPart>
        <Part />
      </LazyPart>,
    );
    expect(container.textContent).toBe('');
    expect(await screen.findByText('dialog')).toBeTruthy();
  });

  // @covers FR-01.38
  it('a failed part shows its own error state and never reloads the tab', async () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Part = lazyNamed(
      (): Promise<{ X: () => null }> =>
        Promise.reject(new TypeError('Failed to fetch dynamically imported module: http://x/a.js')),
      'X',
    );
    render(
      <LazyPart>
        <Part />
      </LazyPart>,
    );
    expect(await screen.findByTestId('lazy-part-error')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });
});
