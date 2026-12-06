/*
 * IntentReportDialog (intent pyramid U9a) — page one as a view: the grade line
 * unchanged, one table row per capability with the report's own numbers, the
 * scenario list, and a plain state for a newer, invalid or absent report.
 */

import { render, screen, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { IntentReportDialog } from "./IntentReportDialog";
import type { IntentReportResponse } from "../../lib/intentReportApi";
import { intentReportFixture } from "./intentReportFixture";

const intentMock = vi.fn<() => { data: IntentReportResponse | undefined; isLoading: boolean; isError: boolean }>();
vi.mock("../../hooks/useIntentReport", () => ({ useIntentReport: () => intentMock() }));

beforeEach(() => intentMock.mockReset());

const renderDialog = () => render(<IntentReportDialog projectId="p1" open onOpenChange={() => {}} />);

// @covers FR-01.43
describe("IntentReportDialog", () => {
  it("shows the grade line with its own contradiction text, unchanged", () => {
    intentMock.mockReturnValue({ data: { status: "ok", report: intentReportFixture() }, isLoading: false, isError: false });
    renderDialog();
    const line = screen.getByTestId("intent-grade-line");
    expect(line.textContent).toBe("Grade A (92/100), but the cross-check is 121 days old and failed.");
    expect(line.getAttribute("data-contradicts")).toBe("true");
  });

  it("lists one row per CAP with the report's own numbers", () => {
    intentMock.mockReturnValue({ data: { status: "ok", report: intentReportFixture() }, isLoading: false, isError: false });
    renderDialog();
    const rows = within(screen.getByTestId("intent-capabilities")).getAllByRole("row");
    expect(rows).toHaveLength(1 + 2); // header + two CAPs
    const cap1 = screen.getByTestId("intent-cap-CAP-01");
    expect(cap1.textContent).toContain("CAP-01");
    expect(cap1.textContent).toContain("1 of 2"); // scenarios proven
    expect(cap1.textContent).toContain("3 of 4"); // requirements covered
    expect(within(cap1).getAllByRole("cell")[3]?.textContent).toBe("2"); // open gaps
  });

  it("lists the scenarios, the unassigned requirements and the summary", () => {
    intentMock.mockReturnValue({ data: { status: "ok", report: intentReportFixture() }, isLoading: false, isError: false });
    renderDialog();
    expect(screen.getByTestId("intent-scn-SCN-01").textContent).toContain("not proven yet (waiting on FR-01.04)");
    expect(screen.getByTestId("intent-scn-SCN-02").getAttribute("data-proven")).toBe("true");
    expect(screen.getByTestId("intent-unassigned").textContent).toContain("1 of 2");
    expect(screen.getByTestId("intent-unassigned").textContent).toContain("FR-09.01");
    expect(screen.getByTestId("intent-summary").textContent).toContain("1 of 2 scenarios are proven");
  });

  it("a report from a newer Shipwright is named, not a crash", () => {
    intentMock.mockReturnValue({ data: { status: "newer", reportVersion: 2 }, isLoading: false, isError: false });
    renderDialog();
    expect(screen.getByTestId("intent-newer").textContent).toContain("newer Shipwright");
  });

  it("invalid, loading and failed-fetch states are plain sentences", () => {
    intentMock.mockReturnValue({ data: { status: "invalid", reason: "bad" }, isLoading: false, isError: false });
    const { unmount } = renderDialog();
    expect(screen.getByTestId("intent-invalid").textContent).toContain("bad");
    unmount();
    intentMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const second = renderDialog();
    expect(screen.getByText("Loading…")).toBeTruthy();
    second.unmount();
    intentMock.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    renderDialog();
    expect(screen.getByText("Could not load the intent report.")).toBeTruthy();
  });
});