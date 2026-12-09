/** Focus after a Triage action form closes (FR-01.38). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { focusBackToRow, rowOrder } from "./triageRowFocus";

const row = (id: string) =>
  `<div class="triage-row" data-testid="triage-item-${id}"><button data-testid="triage-row-${id}-more">m</button></div>`;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = row("a") + row("b") + row("c");
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const focused = () => (document.activeElement as HTMLElement).dataset.testid;

// @covers FR-01.38
describe("focusBackToRow", () => {
  it("returns to the finding's own three dots", () => {
    focusBackToRow("b", rowOrder());
    vi.runAllTimers();
    expect(focused()).toBe("triage-row-b-more");
  });

  it("moves to the next finding when this one left the list", () => {
    const order = rowOrder();
    document.querySelector('[data-testid="triage-item-b"]')!.remove();
    focusBackToRow("b", order);
    vi.runAllTimers();
    expect(focused()).toBe("triage-row-c-more");
  });

  it("does nothing once cancelled (the page is gone)", () => {
    focusBackToRow("b", rowOrder())();
    vi.runAllTimers();
    expect(document.activeElement).toBe(document.body);
  });
});
