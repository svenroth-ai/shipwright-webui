import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import ProjectsPage from "./ProjectsPage";

const project = { id: "p", name: "Demo", path: "/p", profile: "custom", status: "active", settings: { shipwrightVersion: "2.0" } };
vi.mock("../hooks/useProjects", async (actual) => ({
  ...(await actual<object>()),
  useProjects: () => ({ data: [project], isLoading: false, isError: false, refetch: vi.fn() }),
}));

// @covers FR-01.60
describe("the Projects page of a 2.0 project", () => {
  it("says a shown grade is the last known one while it is kept", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const body = url.endsWith("/sw-freshness")
          ? { status: [], documents: ["p"], catalogue: [], grade: ["p"] }
          : {};
        return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ProjectsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId("sw-refreshing")).toHaveTextContent("Showing the last known values.");
  });
});
