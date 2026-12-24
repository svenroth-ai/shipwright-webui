/*
 * A feed whose reader is at the end stays there when it loses height (FR-01.86).
 */
import { render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useEndOnShrink } from "./useEndOnShrink";

let fire: () => void = () => undefined;
class FakeObserver {
  constructor(cb: () => void) { fire = cb; }
  observe(): void { /* driven by hand */ }
  disconnect(): void { fire = () => undefined; }
}
function Feed({ follows, toEnd }: { follows: () => boolean; toEnd: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEndOnShrink(ref, follows, toEnd);
  return <div ref={ref} data-testid="feed" />;
}
const height = (el: HTMLElement, value: number) => Object.defineProperty(el, "clientHeight", { configurable: true, get: () => value });

afterEach(() => vi.unstubAllGlobals());

describe("a feed that loses height", () => {
  // @covers FR-01.86
  it("goes to the end when the reader follows it, and only on a loss of height", () => {
    vi.stubGlobal("ResizeObserver", FakeObserver);
    const toEnd = vi.fn();
    let follows = true;
    const { getByTestId } = render(<Feed follows={() => follows} toEnd={toEnd} />);
    const el = getByTestId("feed");
    height(el, 600); fire(); // first measure, taller than the 0 of the test page: nothing
    expect(toEnd).not.toHaveBeenCalled();
    height(el, 300); fire(); // the keyboard opened
    expect(toEnd).toHaveBeenCalledTimes(1);
    height(el, 600); fire(); // it closed again
    expect(toEnd).toHaveBeenCalledTimes(1);
    height(el, 0); fire(); // hidden behind another tab
    height(el, 600); fire(); // and back: not a loss
    expect(toEnd).toHaveBeenCalledTimes(1);
    follows = false;
    height(el, 300); fire(); // the reader is further up: left alone
    expect(toEnd).toHaveBeenCalledTimes(1);
  });
});
