import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SwRefreshingLine } from "./SwRefreshingLine";

const projects = vi.fn();
vi.mock("../../hooks/useProjects", () => ({ useProjects: () => ({ data: projects() }) }));

const fetchMock = vi.fn();
const answer = (body: unknown) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
const version = (v: string) => projects.mockReturnValue([{ id: "p", settings: { shipwrightVersion: v } }]);

function show(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

// @covers FR-01.59
describe("SwRefreshingLine", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    version("2.0");
  });

  it("shows the line while the project's kept status is served", async () => {
    answer({ status: ["p"], documents: [] });
    show(<SwRefreshingLine projectId="p" />);
    expect(await screen.findByTestId("sw-refreshing")).toHaveTextContent("Showing the last known values.");
  });

  it("counts kept documents on the Ship's Log only, and no other project", async () => {
    answer({ status: [], documents: ["p"] });
    show(
      <>
        <SwRefreshingLine projectId="p" />
        <SwRefreshingLine projectId="other" documents />
        <SwRefreshingLine documents />
      </>,
    );
    expect(await screen.findAllByTestId("sw-refreshing")).toHaveLength(1);
  });

  it("asks nothing and shows nothing without a 2.0 project", async () => {
    version("1.0");
    answer({ status: ["p"], documents: [] });
    show(<SwRefreshingLine />);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("sw-refreshing")).toBeNull();
  });
});
