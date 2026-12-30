import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SwRefreshingLine } from "./SwRefreshingLine";

const projects = vi.fn();
vi.mock("../../hooks/useProjects", () => ({ useProjects: () => ({ data: projects() }) }));

const fetchMock = vi.fn();
const answer = (body: unknown) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
const version = (v: string) => projects.mockReturnValue([{ id: "p", settings: { shipwrightVersion: v } }]);
const kept = (over: Record<string, string[]>) => ({ status: [], documents: [], catalogue: [], grade: [], ...over });

function show(node: React.ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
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
    answer(kept({ status: ["p"] }));
    show(<SwRefreshingLine projectId="p" />);
    expect(await screen.findByTestId("sw-refreshing")).toHaveTextContent("Showing the last known values.");
  });

  it("counts kept documents on the Ship's Log only, and no other project", async () => {
    answer(kept({ documents: ["p"] }));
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
    answer(kept({ status: ["p"] }));
    show(<SwRefreshingLine />);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("sw-refreshing")).toBeNull();
  });

  it("asks nothing on a 1.0 project's page beside a 2.0 project", async () => {
    projects.mockReturnValue([
      { id: "p", settings: { shipwrightVersion: "2.0" } },
      { id: "old", settings: { shipwrightVersion: "1.0" } },
    ]);
    answer(kept({ status: ["p"] }));
    show(<SwRefreshingLine projectId="old" documents grade />);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches each list again when its own read ends, for that project only", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    answer(kept({ catalogue: ["p"], grade: ["p"], documents: ["p"] }));
    show(<SwRefreshingLine projectId="p" documents />, client);
    await screen.findByTestId("sw-refreshing");
    const next = async (body: unknown) => {
      invalidate.mockClear();
      answer(body);
      await client.refetchQueries({ queryKey: ["sw-freshness"] });
    };
    await next(kept({ grade: ["p"], documents: ["p"] }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["shipslog-docs", "p"] }));
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sw-refreshing")).toBeInTheDocument();
    await next(kept({}));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["compliance", "p"] }));
    expect(invalidate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId("sw-refreshing")).toBeNull());
  });
});
