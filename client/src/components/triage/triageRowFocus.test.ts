/** Focus after a Triage action form closes (FR-01.38). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { focusBackToRow, rowOrder } from "./triageRowFocus";

const row = (id: string) =>
  `<div class="triage-row" data-project="p1" data-testid="triage-item-${id}"><button data-testid="triage-row-${id}-more">m</button></div>`;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = row("a") + row("b") + row("c");
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const at = (id: string, projectId = "p1") => ({ projectId, id });
const focused = () => (document.activeElement as HTMLElement).dataset.testid;

// @covers FR-01.38
describe("focusBackToRow", () => {
  it("returns to the finding's own three dots", () => {
    focusBackToRow(at("b"), rowOrder());
    vi.runAllTimers();
    expect(focused()).toBe("triage-row-b-more");
  });

  it("takes the same id of the right project", () => {
    document.body.innerHTML += row("b").replace("p1", "p2").replace(">m<", ">other<");
    focusBackToRow(at("b", "p2"), rowOrder());
    vi.runAllTimers();
    expect(document.activeElement).toHaveTextContent("other");
  });

  it("moves to the next finding when this one left the list", () => {
    const order = rowOrder();
    document.querySelector('[data-testid="triage-item-b"]')!.remove();
    focusBackToRow(at("b"), order);
    vi.runAllTimers();
    expect(focused()).toBe("triage-row-c-more");
  });

  it("does nothing once cancelled (the page is gone)", () => {
    focusBackToRow(at("b"), rowOrder())();
    vi.runAllTimers();
    expect(document.activeElement).toBe(document.body);
  });
});
