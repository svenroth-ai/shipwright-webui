/*
 * ProjectFilterDropdown width (iterate-2026-06-15 phone-header-polish #3).
 * The phone top-bar `fluid` variant must size to content (capped at 60vw +
 * truncate), NOT span the full bar width; the default keeps its 220px floor.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ProjectFilterDropdown } from "./ProjectFilterDropdown";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  // Unseeded project/task queries would hit fetch — stall them so the trigger
  // renders with its default ("All projects") label and no rejection escapes.
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
});

function renderDropdown(
  props: {
    fluid?: boolean;
    showCounts?: boolean;
    value?: string | null;
    onChange?: (id: string | null) => void;
  } = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ProjectFilterDropdown {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.getByTestId("project-filter-dropdown");
}

describe("ProjectFilterDropdown width (#3)", () => {
  // @covers FR-01.38
  it("fluid: content-width capped at 60vw + min-w-0, not full-width", () => {
    const btn = renderDropdown({ fluid: true });
    expect(btn.className).toContain("max-w-[60vw]");
    expect(btn.className).toContain("min-w-0");
    expect(btn.className).not.toContain("w-full");
    expect(btn.className).not.toContain("min-w-[220px]");
  });

  // @covers FR-01.38
  it("default (non-fluid): keeps the 220px min-width floor", () => {
    const btn = renderDropdown();
    expect(btn.className).toContain("min-w-[220px]");
    expect(btn.className).not.toContain("max-w-[60vw]");
  });
});

describe("ProjectFilterDropdown task counts (iterate-2026-11-09-triage-polish-r3)", () => {
  // @covers FR-01.30
  it("shows the task count by default and drops it when showCounts is false", () => {
    expect(renderDropdown().textContent).toMatch(/[\d–]+ tasks?/);
    cleanup();
    expect(renderDropdown({ showCounts: false }).textContent).not.toMatch(/\d+ tasks?/);
  });
});

describe("ProjectFilterDropdown controlled mode (iterate-2026-11-18-triage-project-filter-independent)", () => {
  // @covers FR-01.30
  it("ignores the shared Board filter and never writes it", () => {
    localStorage.setItem("webui.activeProjectId", "board-project");
    const btn = renderDropdown({ value: null, onChange: vi.fn() });
    expect(btn.textContent).toContain("All projects");
    expect(localStorage.getItem("webui.activeProjectId")).toBe("board-project");
    localStorage.removeItem("webui.activeProjectId");
  });
});

describe("ProjectFilterDropdown counts while loading", () => {
  // @covers FR-01.64
  it("shows a dash, never a made-up 0, until the task list has answered", () => {
    const btn = renderDropdown();
    expect(btn.textContent).toContain("– tasks");
    expect(btn.textContent).not.toContain("0 tasks");
  });
});
