import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OPEN_PALETTE_EVENT } from '../../lib/paletteBus';
import { SidebarNav } from './SidebarNav';

function renderNav() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><SidebarNav inboxCount={0} triageCount={0} /></MemoryRouter>
    </QueryClientProvider>,
  );
}

// @covers FR-01.38
describe('SidebarNav "Jump to" (design-check C3)', () => {
  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      onchange: null, addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
    localStorage.clear();
    sessionStorage.clear();
  });

  it('shows a Jump to button with the chord above Task Board and opens the command palette', () => {
    renderNav();
    const jump = screen.getByTestId('sidebar-jump-to');
    expect(jump).toHaveTextContent('Jump to');
    expect(jump.querySelector('kbd')?.textContent).toMatch(/^(Ctrl\+K|⌘K)$/);
    expect(jump.compareDocumentPosition(screen.getByText('Task Board')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const opened = vi.fn();
    window.addEventListener(OPEN_PALETTE_EVENT, opened);
    fireEvent.click(jump);
    expect(opened).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_PALETTE_EVENT, opened);
  });

  it('is hidden in the collapsed rail', () => {
    renderNav();
    fireEvent.click(screen.getByRole('button', { name: /collapse sidebar/i }));
    expect(screen.queryByTestId('sidebar-jump-to')).toBeNull();
  });
});
