/**
 * Snooze on a phone or tablet (FR-01.38): the presets as an action list and a
 * date form. Nothing is sent until a choice is tapped.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { minRevisitDate, snoozePresets } from "../../lib/triageSnooze";
import { entry } from "../../test/triageFixtures";
import { TriageSnoozeSheet } from "./TriageSnoozeSheet";

const api = vi.hoisted(() => ({ snooze: vi.fn() }));
vi.mock("../../lib/triageApi", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  snoozeTriageItem: api.snooze,
  fetchTriage: vi.fn(async () => ({ items: [], origin: { write: { available: true } } })),
}));
vi.mock("../../hooks/useWidthClass", () => ({ useWidthClass: () => "compact", useInputMode: () => "touch" }));

const item = entry("p1", { id: "trg-s1" }).item;

function mount() {
  const onClose = vi.fn();
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TriageSnoozeSheet request={{ kind: "snooze", projectId: "p1", item, reason: " later ", onDone }} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose, onDone };
}

beforeEach(() => {
  api.snooze.mockReset();
});

// @covers FR-01.38
describe("TriageSnoozeSheet", () => {
  it("sends the tapped preset with the reason and closes", async () => {
    api.snooze.mockResolvedValue({ ok: true });
    const { onClose, onDone } = mount();
    expect(api.snooze).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("triage-snooze-week"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onDone).toHaveBeenCalled();
    expect(api.snooze).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ triageId: "trg-s1", reason: "later", revisitAt: snoozePresets().week }),
    );
  });

  it("sends a picked date only from the date form's button", async () => {
    api.snooze.mockResolvedValue({ ok: true });
    const { onClose } = mount();
    fireEvent.click(screen.getByTestId("triage-snooze-pick"));
    expect(api.snooze).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("triage-snooze-date"), { target: { value: "" } });
    expect(screen.getByTestId("triage-snooze-date-go")).toBeDisabled();
    fireEvent.change(screen.getByTestId("triage-snooze-date"), { target: { value: minRevisitDate() } });
    fireEvent.click(screen.getByTestId("triage-snooze-date-go"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.snooze).toHaveBeenCalledWith("p1", expect.objectContaining({ revisitAt: minRevisitDate() }));
  });

  it("shows why a send failed and stays open", async () => {
    api.snooze.mockResolvedValue({ ok: false, status: 409, body: { message: "Already decided" } });
    const { onClose } = mount();
    fireEvent.click(screen.getByTestId("triage-snooze-nodate"));
    expect(await screen.findByTestId("triage-snooze-error")).toHaveTextContent("Already decided");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("says when the server cannot be reached", async () => {
    api.snooze.mockRejectedValue(new Error("offline"));
    mount();
    fireEvent.click(screen.getByTestId("triage-snooze-tomorrow"));
    expect(await screen.findByTestId("triage-snooze-error")).toHaveTextContent("could not reach the server");
  });
});
