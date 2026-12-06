/*
 * ShipsLogDocumentsPanel — the "Intent" entry (intent pyramid U9a): present only
 * when the project has an intent report to read; the other groups are unchanged.
 */

import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { ShipsLogDocumentsPanel } from "./ShipsLogDocumentsPanel";
import type { ShipsLogDocsResponse } from "../../lib/shipsLogDocsApi";
import type { IntentReportResponse } from "../../lib/intentReportApi";
import { intentReportFixture } from "./intentReportFixture";

const docsMock = vi.fn<() => { data: ShipsLogDocsResponse | undefined; isLoading: boolean; isError: boolean }>();
const intentMock = vi.fn<() => { data: IntentReportResponse | undefined }>();
vi.mock("../../hooks/useShipsLogDocs", () => ({ useShipsLogDocs: () => docsMock() }));
vi.mock("../../hooks/useIntentReport", () => ({ useIntentReport: () => intentMock() }));
vi.mock("../external/SmartViewer/SmartViewerModal", () => ({ SmartViewerModal: () => null }));

const OK: ShipsLogDocsResponse = {
  status: "ok",
  requirements: [],
  iterateSpecs: [],
  agentDocs: [],
  compliance: [],
  pendingDocUpdates: [],
  skippedDocUpdates: 0,
  pendingDocUpdatesUnreadable: false,
};

beforeEach(() => {
  docsMock.mockReset();
  intentMock.mockReset();
  docsMock.mockReturnValue({ data: OK, isLoading: false, isError: false });
});

// @covers FR-01.59
describe("ShipsLogDocumentsPanel - Intent entry", () => {
  it("shows the Intent entry for a valid report and opens the intent view on click", () => {
    intentMock.mockReturnValue({ data: { status: "ok", report: intentReportFixture() } });
    const onOpen = vi.fn();
    render(<ShipsLogDocumentsPanel projectId="p1" onOpenIntent={onOpen} />);
    expect(screen.getByRole("heading", { level: 3, name: "Intent" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("shipslog-intent-entry"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("also shows it for a report from a newer Shipwright (the view explains it)", () => {
    intentMock.mockReturnValue({ data: { status: "newer", reportVersion: 2 } });
    render(<ShipsLogDocumentsPanel projectId="p1" onOpenIntent={() => {}} />);
    expect(screen.getByTestId("shipslog-intent-entry")).toBeTruthy();
  });

  it("no entry when the report is absent, not applicable, invalid or still loading", () => {
    for (const data of [{ status: "not_applicable" }, { status: "invalid", reason: "x" }, undefined] as const) {
      intentMock.mockReturnValue({ data: data as IntentReportResponse | undefined });
      const { unmount } = render(<ShipsLogDocumentsPanel projectId="p1" onOpenIntent={() => {}} />);
      expect(screen.queryByTestId("shipslog-intent-entry")).toBeNull();
      expect(screen.queryByRole("heading", { level: 3, name: "Intent" })).toBeNull();
      unmount();
    }
  });
});