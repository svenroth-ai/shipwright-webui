/* The steps of a Shipwright 2.0 campaign: only what the status export says. */
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { Campaign, CampaignStep } from "../../lib/campaignsApi";
import { CampaignDagSteps } from "./CampaignDagSteps";

vi.mock("../../hooks/useTaskStates", () => ({
  useTaskStates: () => ({ data: [{ id: "blocked", label: "Blocked", color: "red", column: null }] }),
}));
vi.mock("../../hooks/useCampaignStepSession", () => ({
  // A left-over 1.0 session with the step's name must not count.
  useCampaignStepSessions: () => () => ({ openTaskId: "old", closed: false, known: true }),
}));

const step = (id: string, over: Partial<CampaignStep>): CampaignStep => ({
  id, slug: id, title: `Intent of ${id}`, status: "pending", specPath: null, commit: null, branch: null, planFirst: false, ...over,
});
const campaign = {
  slug: "c", readOnly: true, nextPending: { id: "ready", specPath: null },
  steps: [
    step("done", { status: "complete", taskId: "sw:p:done", card: { state: "done" } }),
    step("ready", { swState: "ready" }),
    step("also-ready", { swState: "ready" }),
    step("waits", { swState: "waiting", waitsFor: ["ready", "also-ready"], dependsOn: ["done", "ready", "also-ready"] }),
    step("stopped", { status: "escalated", note: "Review rejected three times", taskId: "sw:p:stopped", card: { state: "idle", taskStateId: "blocked" } }),
  ],
} as unknown as Campaign;

const show = () =>
  render(
    <MemoryRouter>
      <CampaignDagSteps campaign={campaign} readiness={undefined} uncheckedNotice={null} />
    </MemoryRouter>,
  );
const row = (id: string) => screen.getByTestId(`campaign-step-${id}`);

describe("2.0 campaign steps", () => {
  // @covers FR-01.33
  it("shows each member in the existing words, with what it waits for and why it stands", () => {
    show();
    expect(row("done").textContent).toContain("Done");
    expect(row("ready").textContent).toContain("Ready");
    expect(row("also-ready").textContent).toContain("Ready");
    expect(row("waits").textContent).toContain("Blocked");
    expect(screen.getAllByTestId("campaign-unit-blocker-waits").map((n) => n.textContent)).toEqual([
      "waiting for ready to merge",
      "waiting for also-ready to merge",
    ]);
    expect(row("stopped").textContent).toContain("Blocked");
    expect(screen.getByTestId("campaign-unit-note-stopped").textContent).toBe("Review rejected three times");
    expect(screen.queryByText("Running")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  // @covers FR-01.33
  it("opens the task page of an existing change only", () => {
    show();
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/tasks/sw:p:done", "/tasks/sw:p:stopped"]);
  });
});
