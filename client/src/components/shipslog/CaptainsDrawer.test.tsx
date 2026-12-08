/*
 * CaptainsDrawer (A16) — sub-scores render ONLY when the reader parsed the
 * dimension table; ungraded shows an honest strip; "Why an A?" opens the
 * details inside the card, from where the real control record
 * (ComplianceDetailModal) opens. No demo literals.
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { CaptainsDrawer } from "./CaptainsDrawer";
import type { ComplianceDimension, ComplianceResponse } from "../../lib/complianceApi";

const complianceMock = vi.fn<() => { data: ComplianceResponse | undefined }>();
vi.mock("../../hooks/useProjectCompliance", () => ({
  useProjectCompliance: () => complianceMock(),
}));

const OK = (dimensions: ComplianceDimension[]): ComplianceResponse => ({
  status: "ok",
  grade: "A",
  score: 98,
  verdict: "Under full control.",
  generatedAt: "2026-07-14T00:00:00Z",
  controlVerdictMarkdown: "## Control Verdict\n\n| | Dimension | Signal | Anchor |",
  ciSecurityMarkdown: "",
  dimensions,
});

const runsMock = vi.fn(() => ({ data: undefined as unknown }));
vi.mock("../../hooks/useRunData", () => ({ useProjectRuns: () => runsMock() }));

beforeEach(() => {
  complianceMock.mockReset();
  runsMock.mockReturnValue({ data: undefined });
});

describe("CaptainsDrawer", () => {
  // @covers FR-01.59
  it("renders sub-scores WHEN the reader parsed the dimension table", () => {
    complianceMock.mockReturnValue({
      data: OK([
        { key: "test-health", label: "Test health", value: "3464/3464", pct: 100, doc: "OpenSSF" },
        { key: "security", label: "Security", value: "0 open high/critical", pct: 100, doc: "NIST" },
      ]),
    });
    render(<CaptainsDrawer projectId="p1" />);
    expect(screen.getByTestId("captains-drawer")).toHaveAttribute("data-graded", "true");
    expect(screen.getByTestId("captains-drawer-subs")).toBeInTheDocument();
    expect(screen.getByTestId("captains-drawer-sub-test-health")).toBeInTheDocument();
    expect(screen.getByTestId("captains-drawer-sub-security")).toBeInTheDocument();
    // Honesty: the eyebrow uses the real grade + score, never a demo literal.
    expect(screen.getByTestId("captains-drawer-eyebrow").textContent).toContain("98/100");
  });

  // @covers FR-01.59
  it("renders NO bars at all when the table was NOT parsed (dimensions empty)", () => {
    complianceMock.mockReturnValue({ data: OK([]) });
    render(<CaptainsDrawer projectId="p1" />);
    expect(screen.getByTestId("captains-drawer")).toHaveAttribute("data-graded", "true");
    expect(screen.queryByTestId("captains-drawer-subs")).toBeNull();
  });

  // @covers FR-01.59
  it("ungraded (missing dashboard) → honest strip, no ring, data-graded=false", () => {
    complianceMock.mockReturnValue({ data: { status: "missing" } });
    render(<CaptainsDrawer projectId="p1" />);
    expect(screen.getByTestId("captains-drawer")).toHaveAttribute("data-graded", "false");
    expect(screen.getByText(/Not graded yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId("captains-drawer-why")).toBeNull();
  });

  const WARN: ComplianceDimension = { key: "security", label: "Security", value: "2 open high", pct: 60, doc: "NIST" };

  // @covers FR-01.38
  it("keeps the details closed until 'Why an A?', and closes them again", async () => {
    complianceMock.mockReturnValue({ data: OK([WARN]) });
    render(<CaptainsDrawer projectId="p1" />);
    const why = screen.getByTestId("captains-drawer-why");
    expect(why).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("captains-drawer-detail")).toBeNull();

    await userEvent.click(why);
    expect(why).toHaveAttribute("aria-expanded", "true");
    const detail = screen.getByTestId("captains-drawer-detail");
    expect(detail).toHaveTextContent("A (98/100). Under full control.");
    // The dashboard's verdict as a word, never as an invented percentage.
    expect(detail).toHaveTextContent("Warning");
    expect(detail).toHaveTextContent("2 open high");
    expect(detail.textContent).not.toContain("60%");
    expect(screen.queryByTestId("compliance-detail-modal")).toBeNull();

    await userEvent.click(why);
    expect(screen.queryByTestId("captains-drawer-detail")).toBeNull();
  });

  // @covers FR-01.38
  it("closes the details when the project changes", async () => {
    complianceMock.mockReturnValue({ data: OK([]) });
    const view = render(<CaptainsDrawer projectId="p1" />);
    await userEvent.click(screen.getByTestId("captains-drawer-why"));
    view.rerender(<CaptainsDrawer projectId="p2" />);
    expect(screen.queryByTestId("captains-drawer-detail")).toBeNull();
  });

  // @covers FR-01.38
  it("draws a grade trend only from two or more scored snapshots", async () => {
    complianceMock.mockReturnValue({ data: OK([]) });
    runsMock.mockReturnValue({
      data: { status: "ok", runs: [], gradeTrend: [{ ts: "2026-07-02", grade: "A", score: 98 }, { ts: "2026-07-01", grade: "B", score: 81 }] },
    });
    render(<CaptainsDrawer projectId="p1" />);
    await userEvent.click(screen.getByTestId("captains-drawer-why"));
    expect(screen.getByTestId("captains-drawer-trend")).toHaveTextContent("81 → 98");
  });

  // @covers FR-01.59
  it("'Full control record' opens the real control record modal", async () => {
    complianceMock.mockReturnValue({ data: OK([]) });
    render(<CaptainsDrawer projectId="p1" />);
    await userEvent.click(screen.getByTestId("captains-drawer-why"));
    expect(screen.queryByTestId("captains-drawer-trend")).toBeNull();
    await userEvent.click(screen.getByTestId("captains-drawer-record"));
    expect(await screen.findByTestId("compliance-detail-modal")).toBeInTheDocument();
  });
});
