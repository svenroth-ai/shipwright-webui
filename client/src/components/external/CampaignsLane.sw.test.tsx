/*
 * The campaigns lane of a Shipwright 2.0 project, fed with what the server's
 * route answers for a contract-shaped export (server test
 * routes/campaigns.sw-contract.test.ts keeps the fixture true).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import route from "../../test/fixtures/sw-campaign-route.json";
import { CampaignsLane } from "./CampaignsLane";

const answer = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", (input: RequestInfo) => {
    const url = String(input);
    if (url.includes("/api/campaigns/")) return answer(route);
    if (url.includes("/api/task-states")) {
      return answer({ data: [{ id: "blocked", label: "Blocked", color: "red", column: null }, { id: "waiting", label: "Waiting", color: "teal", column: null }] });
    }
    return answer({ tasks: [], data: [] });
  });
});
afterEach(() => vi.unstubAllGlobals());

const row = (id: string) => screen.getByTestId(`campaign-step-${id}`);

describe("2.0 campaigns lane", () => {
  // @covers FR-01.33
  it("shows every member as the board and the export say", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <CampaignsLane projectId="p1" project={{ id: "p1", name: "p", path: "/p", profile: "custom", status: "active", lastActive: "", createdAt: "" }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const strip = await screen.findByTestId("campaign-strip-export-feature");
    fireEvent.click(strip.querySelector("button")!);
    await waitFor(() => expect(row("asks").textContent).toContain("Waiting"));
    const words: Record<string, string> = {
      shipped: "Done", running: "In progress", idle: "Idle", broken: "Blocked", "branch-only": "Pending", ready: "Ready", waits: "Blocked",
    };
    for (const [id, word] of Object.entries(words)) expect(row(id).textContent).toContain(word);
    expect(screen.getByTestId("campaign-unit-note-broken").textContent).toBe("The change record cannot be read\nReview rejected three times");
    expect(screen.getByTestId("campaign-unit-note-branch-only").textContent).toBe("Without a worktree");
    expect(screen.getByTestId("campaign-unit-blocker-waits").textContent).toBe("waiting for running to merge");
    expect(row("branch-only").querySelector("a")).toBeNull();
    expect(row("ready").querySelector("a")).toBeNull();
    expect(row("idle").querySelector("a")?.getAttribute("href")).toBe("/tasks/sw:p1:idle");
  });
});
