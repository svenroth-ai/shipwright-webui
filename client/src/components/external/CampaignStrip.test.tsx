import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import type { Campaign } from "../../lib/campaignsApi";
import { CampaignStrip } from "./CampaignStrip";

vi.mock("../../hooks/useExternalTasks", () => ({ useExternalTasks: () => ({ data: [], isError: false }) }));
// the line's button has its own test (CampaignStripAction.test.tsx)
vi.mock("./CampaignStripAction", () => ({ CampaignStripAction: () => null }));
vi.mock("./CampaignLaneCard", () => ({
  CampaignLaneCard: () => <div data-testid="stub-card" />,
  LifecycleBadge: () => <span />,
}));

const campaign = (slug: string): Campaign => ({
  slug, intent: "do", branchStrategy: "stacked", expandsTriage: null,
  status: "active", steps: [], done: 1, total: 3, nextPending: null,
});
const toggle = (slug: string) => screen.getByTestId(`campaign-strip-${slug}-toggle`);

// @covers FR-01.38
describe("CampaignStrip", () => {
  beforeEach(() => localStorage.clear());

  it("is one line until opened, and mounts the card only while open", () => {
    render(<CampaignStrip campaign={campaign("a")} />);
    expect(toggle("a")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("stub-card")).toBeNull();
    fireEvent.click(toggle("a"));
    expect(screen.getByTestId("stub-card")).toBeInTheDocument();
    fireEvent.click(toggle("a"));
    expect(screen.queryByTestId("stub-card")).toBeNull();
  });

  it("remembers which campaign is open, per slug", () => {
    const first = render(<CampaignStrip campaign={campaign("a")} />);
    fireEvent.click(toggle("a"));
    first.unmount();
    render(
      <>
        <CampaignStrip campaign={campaign("a")} />
        <CampaignStrip campaign={campaign("b")} />
      </>,
    );
    expect(toggle("a")).toHaveAttribute("aria-expanded", "true");
    expect(toggle("b")).toHaveAttribute("aria-expanded", "false");
  });

  it("stays one line when the stored value is not a real choice", () => {
    localStorage.setItem("webui:campaign-card-collapsed:a", "null");
    render(<CampaignStrip campaign={campaign("a")} />);
    expect(toggle("a")).toHaveAttribute("aria-expanded", "false");
  });
});
