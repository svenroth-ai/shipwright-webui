import { act, renderHook, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useTabletBoardPaging, useTabletTools } from './useWidthClass';

class Media extends EventTarget {
  constructor(public matches: boolean) { super(); }

  setMatches(matches: boolean) {
    this.matches = matches;
    this.dispatchEvent(new Event('change'));
  }
}

function useTabletModes() {
  return { toolbar: useTabletTools(), paging: useTabletBoardPaging() };
}

const narrowTouch = '(pointer: coarse) and (min-width: 768px) and (max-width: 899px)';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// @covers FR-01.38
it('keeps the toolbar on rotation, stops column paging, and releases both subscriptions on unmount', () => {
  const narrow = new Media(true);
  const upright = new Media(true);
  const removeNarrow = vi.spyOn(narrow, 'removeEventListener');
  const removeUpright = vi.spyOn(upright, 'removeEventListener');
  vi.stubGlobal('matchMedia', (query: string) => {
    if (query === narrowTouch) return narrow;
    if (query === `${narrowTouch} and (orientation: portrait)`) return upright;
    return new Media(false);
  });

  const { result, unmount } = renderHook(useTabletModes);
  expect(result.current).toEqual({ toolbar: true, paging: true });
  act(() => upright.setMatches(false));
  expect(result.current).toEqual({ toolbar: true, paging: false });
  act(() => narrow.setMatches(false));
  expect(result.current).toEqual({ toolbar: false, paging: false });
  unmount();

  expect(removeNarrow).toHaveBeenCalledWith('change', expect.any(Function));
  expect(removeUpright).toHaveBeenCalledWith('change', expect.any(Function));
});

// @covers FR-01.38
it('keeps the existing layout when matchMedia is unavailable', () => {
  vi.stubGlobal('matchMedia', undefined);
  const { result } = renderHook(useTabletModes);
  expect(result.current).toEqual({ toolbar: false, paging: false });
});
