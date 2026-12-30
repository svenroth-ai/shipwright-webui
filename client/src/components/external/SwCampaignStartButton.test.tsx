/* "Start campaign" of a 2.0 campaign on the line and the card: one click, sw's words, no second run. Invented ids. */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Campaign } from "../../lib/campaignsApi";
import { CampaignStripAction } from "./CampaignStripAction";

const campaign = (over: Partial<Campaign> = {}) =>
  ({
    slug: "first", status: "active", readOnly: true, done: 0, total: 2, nextPending: null,
    steps: [{ id: "a", status: "pending" }, { id: "b", status: "pending" }], ...over,
  }) as unknown as Campaign;

const show = (value: Campaign) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CampaignStripAction campaign={value} project={{ id: "p1" } as never} />
    </QueryClientProvider>,
  );
const button = () => screen.queryByTestId("strip-campaign-start-first");

afterEach(() => vi.unstubAllGlobals());

// @covers FR-01.01
describe("Start campaign of a 2.0 campaign", () => {
  it("sends the members that are shown, once for a double click", async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    show(campaign({ swStartable: true }));
    expect(button()).toHaveTextContent("Start campaign");
    fireEvent.click(button()!);
    fireEvent.click(button()!);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/external/projects/p1/sw-campaigns/first/start");
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({ members: ["a", "b"] });
  });

  it("names the client the run would use, without promising a review", () => {
    show(campaign({ swStartable: true, swClient: "codex" }));
    expect(button()).toHaveAttribute("title", "Launch every remaining sub-iterate, unattended, with Codex");
  });

  it("shows a refusal in the server's words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Campaign first is already running" }), { status: 409 })));
    show(campaign({ swStartable: true }));
    fireEvent.click(button()!);
    expect(await screen.findByTestId("strip-campaign-start-failure-first")).toHaveTextContent("Campaign first is already running");
  });

  it("says that a run is attached, and offers nothing while it is", () => {
    show(campaign({ attachedRun: true }));
    expect(button()).toHaveTextContent("Run attached");
    expect(button()).toBeDisabled();
  });

  it.each<[string, Partial<Campaign>]>([
    ["it cannot be told", { swNote: "invented" }],
    ["it is complete", { status: "complete", swStartable: true }],
    ["the export does not say", {}],
  ])("shows no control when %s", (_name, over) => {
    show(campaign(over));
    expect(button()).toBeNull();
  });
});
