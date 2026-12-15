import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let lastCloseAutoFocus: ((event: Event) => void) | undefined;
vi.mock('./BoardFilterSheet', () => ({
  BoardFilterSheet: (props: { open: boolean; onOpenChange: (open: boolean) => void; title: string; onCloseAutoFocus?: (event: Event) => void }) => {
    lastCloseAutoFocus = props.onCloseAutoFocus;
    return props.open ? <div role="dialog" aria-label={props.title}><button type="button" onClick={() => props.onOpenChange(false)}>Done</button></div> : null;
  },
}));

import { TabletBoardFilters } from './TabletBoardFilters';

const filters = {
  statusFilter: new Set<string>(), taskStateFilter: new Set<string>(), tagFilter: new Set<string>(),
  leadTagFilter: new Set<string>(), claimFilter: false,
} as never;

function setup(focusReplacement = () => false) {
  const triggerRef = createRef<HTMLButtonElement>();
  render(<TabletBoardFilters triggerRef={triggerRef} focusReplacement={focusReplacement} filters={filters} view="board" onViewChange={() => {}} />);
  return triggerRef;
}

beforeEach(() => { lastCloseAutoFocus = undefined; });
afterEach(() => { document.querySelectorAll('[data-compliance-layer]').forEach((n) => n.remove()); });

// @covers FR-01.38
it('opens the shared sheet from one View and filters button and closes it again', () => {
  setup();
  const trigger = screen.getByRole('button', { name: 'View and filters' });
  expect(trigger).not.toHaveAttribute('data-active');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByRole('dialog', { name: 'View and filters' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

// @covers FR-01.38
it('marks the button active when a filter is set', () => {
  const triggerRef = createRef<HTMLButtonElement>();
  render(<TabletBoardFilters triggerRef={triggerRef} focusReplacement={() => false} view="board" onViewChange={() => {}}
    filters={{ ...(filters as object), claimFilter: true } as never} />);
  expect(screen.getByRole('button', { name: 'View and filters' })).toHaveAttribute('data-active', 'true');
});

// @covers FR-01.38
it('leaves focus return to the sheet while the trigger is still in the page', () => {
  setup();
  const event = new Event('focus', { cancelable: true });
  lastCloseAutoFocus?.(event);
  expect(event.defaultPrevented).toBe(false);
});

// @covers FR-01.38
it('hands focus to the replacement toolbar when rotation removed the trigger', () => {
  const focusReplacement = vi.fn(() => true);
  const triggerRef = setup(focusReplacement);
  Object.defineProperty(triggerRef.current!, 'isConnected', { value: false });
  const event = new Event('focus', { cancelable: true });
  lastCloseAutoFocus?.(event);
  expect(focusReplacement).toHaveBeenCalledOnce();
  expect(event.defaultPrevented).toBe(true);
});

// @covers FR-01.38
it('keeps focus on a compliance report that sits above the sheet', () => {
  const focusReplacement = vi.fn(() => false);
  const triggerRef = setup(focusReplacement);
  Object.defineProperty(triggerRef.current!, 'isConnected', { value: false });
  const layer = document.createElement('div');
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('data-compliance-layer', '');
  document.body.appendChild(layer);
  const event = new Event('focus', { cancelable: true });
  lastCloseAutoFocus?.(event);
  expect(focusReplacement).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(true);
});
