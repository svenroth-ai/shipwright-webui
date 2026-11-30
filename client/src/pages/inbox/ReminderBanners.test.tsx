/*
 * ReminderBanners — a real reminder fault is ONE compact red line; the affected
 * projects and the tool's own text sit behind a closed Details toggle.
 */
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";

import { ReminderBanners } from "./ReminderBanners";
import { reminderProblems } from "./reminderProblems";

const nameOf = (id: string) => (id === "p1" ? "Shipwright WebUI" : id);

// @covers FR-01.76
describe("ReminderBanners", () => {
  it("a real failure is ONE compact line; the affected projects and tool detail sit behind a closed Details", () => {
    render(<ReminderBanners problems={reminderProblems([{ projectId: "p1", state: "failed", reason: "boom detail" }], false)} nameOf={nameOf} onRetry={() => {}} />);
    const banner = screen.getByTestId("inbox-reminders-unavailable");
    const details = within(banner).getByTestId("inbox-reminders-unavailable-details");
    expect([details.tagName, details.hasAttribute("open"), details.querySelector("summary")?.textContent]).toEqual(["DETAILS", false, "Details"]);
    expect(details).toHaveTextContent(/Shipwright WebUI.*boom detail/);
    expect(banner).toHaveTextContent("The reminder tool could not be used");
  });

  it("an unknown answer format without a tool text explains itself in Details", () => {
    render(<ReminderBanners problems={reminderProblems([{ projectId: "p1", state: "unsupported-version" }], false)} nameOf={nameOf} onRetry={() => {}} />);
    expect(screen.getByTestId("inbox-reminders-unavailable-details")).toHaveTextContent("newer format");
  });

  it("a failed first request says the list could not be loaded", () => {
    render(<ReminderBanners problems={reminderProblems(undefined, true)} nameOf={nameOf} onRetry={() => {}} />);
    expect(screen.getByTestId("inbox-reminders-unavailable")).toHaveTextContent("could not be loaded");
  });

  it("renders nothing when the reminder tool is simply not installed anywhere", () => {
    const none = { state: "engine-unavailable", notInstalled: true };
    const { container } = render(<ReminderBanners problems={reminderProblems([{ projectId: "p1", ...none }], false)} nameOf={nameOf} onRetry={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
