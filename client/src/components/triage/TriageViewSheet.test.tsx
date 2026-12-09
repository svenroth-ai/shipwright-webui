/**
 * The phone's "View and filters" sheet (FR-01.38): grouping, density, filters,
 * Reset view and Done.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { useTriageViewState } from "../../hooks/useTriageViewState";
import { computeFacets } from "../../lib/triageFacets";
import { entry } from "../../test/triageFixtures";
import { TriageViewSheet } from "./TriageViewSheet";

const entries = [entry("p1", { id: "trg-v1", severity: "high" })];

function Host() {
  const view = useTriageViewState();
  return <TriageViewSheet view={view} facets={computeFacets(entries)} parkedCount={2} />;
}

const open = () => fireEvent.click(screen.getByTestId("triage-view-button"));

beforeEach(() => {
  localStorage.clear();
});

// @covers FR-01.38
describe("TriageViewSheet", () => {
  it("marks the button once the view differs, and Reset view clears it", () => {
    render(<Host />);
    const button = screen.getByTestId("triage-view-button");
    expect(button).not.toHaveAttribute("data-active");
    open();
    fireEvent.click(screen.getByTestId("triage-group-severity"));
    expect(screen.getByTestId("triage-group-severity")).toHaveAttribute("aria-pressed", "true");
    expect(button).toHaveAttribute("data-active");
    fireEvent.click(screen.getByTestId("triage-filter-reset-view"));
    expect(button).not.toHaveAttribute("data-active");
    expect(screen.queryByTestId("triage-view-sheet")).toBeNull();
  });

  it("ticks a filter and the parked switch, switches density and closes on Done", () => {
    render(<Host />);
    open();
    const filter = screen.getByTestId("triage-filter-severities-high");
    fireEvent.click(filter);
    expect(filter).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByTestId("triage-filter-show-parked"));
    expect(screen.getByTestId("triage-filter-show-parked")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByText("Compact"));
    fireEvent.click(screen.getByText("Done"));
    expect(screen.queryByTestId("triage-view-sheet")).toBeNull();
  });
});
