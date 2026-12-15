import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TabletBoardPages } from './TabletBoardPages';

// @covers FR-01.38/AC03
it('centres a requested column and updates the accessible selection, but ignores a missing panel', () => {
  render(
    <TabletBoardPages railClassName="board-rail">
      <div data-board-column="backlog">Backlog tasks</div>
      <div data-board-column="done">Done tasks</div>
    </TabletBoardPages>,
  );
  const rail = screen.getByTestId('task-board-columns');
  const scrollTo = vi.fn();
  Object.defineProperty(rail, 'scrollTo', { value: scrollTo });
  rail.scrollLeft = 100;
  vi.spyOn(rail, 'getBoundingClientRect').mockReturnValue(new DOMRect(60, 0, 640, 400));
  vi.spyOn(screen.getByText('Done tasks'), 'getBoundingClientRect').mockReturnValue(new DOMRect(600, 0, 285, 400));

  const backlog = screen.getByRole('button', { name: 'Backlog' });
  const done = screen.getByRole('button', { name: 'Done' });
  expect(backlog).toHaveAttribute('aria-current', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'In progress' }));
  expect(scrollTo).not.toHaveBeenCalled();
  expect(backlog).toHaveAttribute('aria-current', 'true');

  fireEvent.click(done);
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ left: 462.5 });
  expect(done).toHaveAttribute('aria-current', 'true');
  expect(backlog).not.toHaveAttribute('aria-current');
});
