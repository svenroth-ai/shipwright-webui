/*
 * GradeResult — the network receipt states what the REPORT says left the
 * machine (network_enrichments), never what the card assumes. A report without
 * the field (an older plugin) is "unknown": the card says so and claims nothing.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

import { GradeResult } from "./GradeResult";
import { GRADE_REPORT } from "./stubData";
import { parseReportModel } from "./reportShape";
import type { ReportModel } from "./types";

afterEach(() => cleanup());

function renderCard(overrides: Record<string, unknown>, drop: string[] = [], path: string | null = null) {
  const raw = { ...(GRADE_REPORT as unknown as Record<string, unknown>), ...overrides };
  for (const k of drop) delete raw[k];
  const parsed = parseReportModel(raw);
  expect(parsed.ok, "the fixture must pass the shape guard").toBe(true);
  const model = (parsed as { ok: true; model: ReportModel }).model;
  render(
    <GradeResult
      path={path}
      report={{ state: "report-ready", model, reason: null, repairCommand: null }}
      dispatch={vi.fn()}
    />,
  );
}

describe("GradeResult — network receipt follows network_enrichments", () => {
  // @covers FR-01.53
  it("empty list → says nothing left the machine, even when the note is silent", () => {
    renderCard({ network_enabled: false, network_note: "", network_enrichments: [] });
    expect(screen.getByTestId("wizard-grade-network-local")).toHaveTextContent("Nothing left your machine");
    expect(screen.queryByTestId("wizard-grade-network")).not.toBeInTheDocument();
  });

  // @covers FR-01.53
  it("non-empty list → lists exactly what went out, and never says nothing left", () => {
    renderCard({
      network_enabled: true,
      network_note: "GitHub enrichment on",
      network_enrichments: ["fetched https://github.com/acme/checkout", "asked GitHub whether acme/checkout is public"],
    });
    const card = screen.getByTestId("wizard-grade-network");
    expect(card).toHaveTextContent("What left your machine");
    expect(card).toHaveTextContent("fetched https://github.com/acme/checkout");
    expect(card).toHaveTextContent("asked GitHub whether acme/checkout is public");
    expect(card).toHaveTextContent("GitHub enrichment on");
    expect(screen.queryByText(/Nothing left your machine/)).not.toBeInTheDocument();
  });

  // @covers FR-01.53
  it("a local report that still lists a request is NOT shown as 'nothing left' (network_enabled=false, list non-empty)", () => {
    renderCard({ network_enabled: false, network_enrichments: ["asked GitHub for the visibility"] });
    expect(screen.getByTestId("wizard-grade-network")).toHaveTextContent("asked GitHub for the visibility");
    expect(screen.queryByTestId("wizard-grade-network-local")).not.toBeInTheDocument();
  });

  // @covers FR-01.53
  it("empty list beside a remote target or network_enabled=true is unknown, never 'nothing left'", () => {
    renderCard({ network_enabled: false, network_enrichments: [] }, [], "https://github.com/acme/checkout");
    expect(screen.getByTestId("wizard-grade-network-unknown")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing left your machine/)).not.toBeInTheDocument();
    cleanup();
    renderCard({ network_enabled: true, network_enrichments: [] });
    expect(screen.getByTestId("wizard-grade-network-unknown")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing left your machine/)).not.toBeInTheDocument();
  });

  // @covers FR-01.53
  it("field missing (older report) → says it is unknown and claims nothing either way", () => {
    renderCard({}, ["network_enrichments", "network_enabled", "network_note"]);
    const card = screen.getByTestId("wizard-grade-network-unknown");
    expect(card).toHaveTextContent(/does not say what left your machine/i);
    expect(screen.queryByText(/Nothing left your machine/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("wizard-grade-network")).not.toBeInTheDocument();
    expect(screen.queryByTestId("wizard-grade-network-local")).not.toBeInTheDocument();
  });
});
