/*
 * LeadSetupWizardPage.test.tsx — the /org/new-lead route host. The wizard
 * itself is mocked so this file stays about the host: since assistant-sessions
 * WU B1 the host mounts the wizard ONLY when Leadwright is present, and a
 * direct visit while it is absent shows only the "not set up" state.
 */
import { render, screen, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import LeadSetupWizardPage from "./LeadSetupWizardPage";
import type { OrgChartPresence } from "../../../hooks/useOrgChartPresence";

let presence: OrgChartPresence = "present";

vi.mock("./LeadSetupWizard", () => ({
  LeadSetupWizard: () => <div data-testid="mock-lead-setup-wizard" />,
}));
vi.mock("../../../hooks/useOrgChartPresence", () => ({
  useOrgChartPresence: () => presence,
}));
vi.mock("../../../hooks/useOrgChart", () => ({
  useOrgChart: () => ({ error: new Error("leadwright_state_invalid") }),
}));

afterEach(cleanup);

describe("LeadSetupWizardPage", () => {
  // @covers FR-01.71
  it("mounts the LeadSetupWizard when Leadwright is present", () => {
    presence = "present";
    render(<LeadSetupWizardPage />);
    expect(screen.getByTestId("mock-lead-setup-wizard")).toBeInTheDocument();
  });

  // @covers FR-01.71
  it("shows only the 'not set up' state, never the wizard, when Leadwright is absent", () => {
    presence = "absent";
    render(<LeadSetupWizardPage />);
    expect(screen.queryByTestId("mock-lead-setup-wizard")).toBeNull();
    expect(screen.getByTestId("lead-setup-not-installed")).toBeInTheDocument();
  });

  // @covers FR-01.71
  it("a broken read shows its error — neither the wizard nor the 'not set up' text", () => {
    presence = "broken";
    render(<LeadSetupWizardPage />);
    expect(screen.queryByTestId("mock-lead-setup-wizard")).toBeNull();
    expect(screen.queryByTestId("lead-setup-not-installed")).toBeNull();
    expect(screen.getByTestId("lead-setup-broken")).toHaveTextContent("leadwright_state_invalid");
  });

  // @covers FR-01.71
  it("shows neither the wizard nor the 'not set up' text while loading", () => {
    presence = "loading";
    render(<LeadSetupWizardPage />);
    expect(screen.queryByTestId("mock-lead-setup-wizard")).toBeNull();
    expect(screen.queryByTestId("lead-setup-not-installed")).toBeNull();
  });
});
