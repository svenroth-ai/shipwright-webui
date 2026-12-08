/*
 * @covers FR-01.38
 * One campaign step is launched once, whichever button is pressed and however
 * often the views remount; a closed line asks the scheduler rarely; an open
 * dialog keeps its step.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CampaignStrip } from "./CampaignStrip";
import { CampaignStripAction } from "./CampaignStripAction";
import { resetStepLaunches } from "../../hooks/campaignStepLaunches";
import type { Campaign } from "../../lib/campaignsApi";

const readiness = vi.hoisted(() => vi.fn());
vi.mock("../../lib/campaignReadinessApi", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchCampaignReadiness: readiness,
}));
const launchStep = vi.hoisted(() => vi.fn());
vi.mock("../../hooks/useLaunchCampaignStep", () => ({ useLaunchCampaignStep: () => launchStep }));

const PROJECT = { id: "p1", name: "p", path: "/p" } as never;
const step = (id: string, status: string, dependsOn: string[] = []) => ({
  id, title: `Title ${id}`, slug: id, status, specPath: `spec/${id}.md`, dependsOn,
});
const campaign = (over: Record<string, unknown> = {}) =>
  ({
    slug: "alpha", status: "active", done: 1, total: 3, intent: "", branchStrategy: null, expandsTriage: null,
    steps: [step("B1", "complete"), step("B2", "pending"), step("B3", "pending")],
    nextPending: { id: "B2", specPath: "spec/B2.md" },
    ...over,
  }) as unknown as Campaign;
const report = (ready: string) => ({
  status: "report",
  report: {
    supported: true, finalized: false, branch_strategy: "stacked",
    units: ["B2", "B3"].map((id) => ({ id, ready: id === ready, state: "pending", blocked_by: [] })),
  },
});

const wrap = (client: QueryClient, ui: ReactElement) => (
  <QueryClientProvider client={client}>
    <MemoryRouter>{ui}</MemoryRouter>
  </QueryClientProvider>
);
const confirm = () => fireEvent.click(screen.getByTestId("campaign-step-confirm-alpha"));
const escape = () => fireEvent.keyDown(screen.getByTestId("campaign-step-dialog-alpha"), { key: "Escape" });

beforeEach(() => {
  localStorage.clear();
  resetStepLaunches();
  readiness.mockReset();
  readiness.mockResolvedValue({ status: "no-loop" });
  launchStep.mockReset();
  launchStep.mockReturnValue(new Promise(() => {}));
});
afterEach(() => vi.useRealTimers());

// @covers FR-01.38
describe("a campaign step launches once", () => {
  it("line confirm, close, card button: the card shows it running and nothing starts again", async () => {
    render(wrap(new QueryClient(), <CampaignStrip campaign={campaign()} project={PROJECT} />));
    fireEvent.click(screen.getByTestId("strip-campaign-step-launch-alpha"));
    confirm();
    escape();
    fireEvent.click(screen.getByTestId("campaign-strip-alpha-toggle"));
    const card = screen.getByTestId("campaign-step-launch-alpha");
    expect(card).toBeDisabled();
    expect(card).toHaveTextContent("Launching…");
    fireEvent.click(card);
    expect(screen.queryByTestId("campaign-step-confirm-alpha")).toBeNull();
    expect(launchStep).toHaveBeenCalledTimes(1);
  });

  it("stays running after the lane is collapsed and shown again, and keeps a failure", async () => {
    let fail!: (v: unknown) => void;
    launchStep.mockReturnValue(new Promise((r) => (fail = r)));
    const client = new QueryClient();
    const first = render(wrap(client, <CampaignStripAction campaign={campaign()} project={PROJECT} />));
    fireEvent.click(screen.getByTestId("strip-campaign-step-launch-alpha"));
    confirm();
    first.unmount();
    render(wrap(client, <CampaignStripAction campaign={campaign()} project={PROJECT} />));
    const again = screen.getByTestId("strip-campaign-step-launch-alpha");
    expect(again).toBeDisabled();
    fireEvent.click(again);
    expect(launchStep).toHaveBeenCalledTimes(1);
    await act(async () => fail({ ok: false, reason: "launch_failed", detail: "nope" }));
    expect(screen.getByTestId("strip-campaign-step-failure-alpha")).toBeInTheDocument();
    expect(screen.getByTestId("strip-campaign-step-launch-alpha")).toBeEnabled();
  });
});

// @covers FR-01.38
describe("the closed line and the scheduler", () => {
  const dependent = () =>
    campaign({ steps: [step("B1", "complete"), step("B2", "pending", ["B1"]), step("B3", "pending", ["B1"])] });

  it("asks once, then only every five minutes, and not on window focus", async () => {
    vi.useFakeTimers();
    readiness.mockResolvedValue(report("B2"));
    render(wrap(new QueryClient(), <CampaignStripAction campaign={dependent()} project={PROJECT} />));
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    await act(async () => {
      window.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(readiness).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(200_000)));
    expect(readiness).toHaveBeenCalledTimes(2);
  });

  it("keeps the step of an open dialog and refuses it once the scheduler says not ready", async () => {
    readiness.mockResolvedValueOnce(report("B2")).mockResolvedValue(report("B3"));
    render(wrap(new QueryClient(), <CampaignStripAction campaign={dependent()} project={PROJECT} />));
    fireEvent.click(await screen.findByTestId("strip-campaign-step-launch-alpha-B2"));
    await waitFor(() => expect(screen.getByTestId("campaign-step-notice-alpha")).toHaveTextContent("no longer reports B2"));
    expect(screen.getByTestId("campaign-step-dialog-alpha")).toHaveTextContent("spec/B2.md");
    expect(screen.getByTestId("campaign-step-confirm-alpha")).toBeDisabled();
  });

  it("keeps the step of an open dialog when the campaign's next step moves on", () => {
    const client = new QueryClient();
    const view = render(wrap(client, <CampaignStripAction campaign={campaign()} project={PROJECT} />));
    fireEvent.click(screen.getByTestId("strip-campaign-step-launch-alpha"));
    view.rerender(
      wrap(client, <CampaignStripAction campaign={campaign({ nextPending: { id: "B3", specPath: "spec/B3.md" } })} project={PROJECT} />),
    );
    expect(screen.getByTestId("campaign-step-dialog-alpha")).toHaveTextContent("spec/B2.md");
    confirm();
    expect(launchStep).toHaveBeenCalledWith(expect.objectContaining({ stepId: "B2" }));
  });
});
