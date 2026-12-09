/*
 * The Inbox badge while the app cannot reach its server (FR-01.38, unit pwa): no number and no "!" on the phone tab
 * bar or the sidebar, so it never contradicts the calm banner; online it still shows both.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { SidebarNav } from "../sidebar/SidebarNav";
import { TabBar } from "./TabBar";

afterEach(() => {
  vi.restoreAllMocks();
  document.head.querySelectorAll('meta[name="shipwright-offline"]').forEach((m) => m.remove());
});

const wrap = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );

const bars = [
  ["the phone tab bar", () => wrap(<TabBar inboxCount={3} inboxProblem triageCount={0} />)],
  ["the sidebar", () => wrap(<SidebarNav inboxCount={3} inboxProblem triageCount={0} />)],
] as const;

describe.each(bars)("Inbox badge on %s", (_name, renderBar) => {
  // @covers FR-01.38
  it("shows the count and the problem mark while online", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    renderBar();
    expect(screen.getByTestId("inbox-badge-problem")).toHaveTextContent("3");
  });

  // @covers FR-01.38
  it("shows neither when the browser is offline", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    renderBar();
    expect(screen.queryByTestId("inbox-badge-problem")).toBeNull();
    expect(screen.queryByText("3")).toBeNull();
  });

  // @covers FR-01.38
  it("shows neither when the server cannot be reached (stored shell)", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    const m = document.createElement("meta");
    m.name = "shipwright-offline";
    m.content = "1";
    document.head.append(m);
    renderBar();
    expect(screen.queryByTestId("inbox-badge-problem")).toBeNull();
    expect(screen.queryByText("3")).toBeNull();
  });
});
