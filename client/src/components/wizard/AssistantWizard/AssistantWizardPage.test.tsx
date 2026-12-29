/*
 * AssistantWizardPage.test.tsx — the /org/new-lead route host (WU 9A). The
 * wizard renders when leadwright.json is present, or when it is absent but
 * the Leadwright CLI answers contract version 1 (the first assistant); the
 * check shows a pending state; a broken file is never treated as absent.
 */
import { cleanup, render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import AssistantWizardPage from "./AssistantWizardPage";
import type { OrgChartPresence } from "../../../hooks/useOrgChartPresence";

let presence: OrgChartPresence = "present";
let availability: { isPending: boolean; isSuccess?: boolean; isError?: boolean; data?: { availability: string; reason: string | null } } = { isPending: true };
const enabledCalls: boolean[] = [];

vi.mock("./CreatorDraftChooser", () => ({CreatorDraftChooser:()=>null}));
vi.mock("./AssistantWizard", () => ({
  AssistantWizard: ({ firstAssistant }: { firstAssistant?: boolean }) => <div data-testid="mock-assistant-wizard" data-first={String(!!firstAssistant)} />,
}));
vi.mock("../../../hooks/useOrgChartPresence", () => ({ useOrgChartPresence: () => presence }));
vi.mock("../../../hooks/useOrgChart", () => ({ useOrgChart: () => ({ error: new Error("leadwright_state_invalid") }) }));
vi.mock("./useAssistantWizardQueries", () => ({
  useCreateAvailability: (enabled: boolean) => {
    enabledCalls.push(enabled);
    return availability;
  },
}));

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

afterEach(() => {
  cleanup();
  enabledCalls.length = 0;
});

describe("AssistantWizardPage — presence gating with the first-assistant exception", () => {
  // @covers FR-01.73
  it("present: the wizard, and the CLI is not asked", () => {
    presence = "present";
    render(<AssistantWizardPage />);
    expect(screen.getByTestId("mock-assistant-wizard")).toHaveAttribute("data-first", "false");
    expect(enabledCalls.every((e) => !e)).toBe(true);
  });

  // @covers FR-01.73
  it("absent: a pending state while the CLI is asked, then the wizard when it answers contract version 1", () => {
    presence = "absent";
    availability = { isPending: true };
    const { rerender } = render(<AssistantWizardPage />);
    expect(screen.getByTestId("lead-setup-cli-pending")).toBeInTheDocument();
    expect(screen.queryByTestId("lead-setup-not-installed")).toBeNull();
    availability = { isPending: false, data: { availability: "cli_ready", reason: null } };
    rerender(<AssistantWizardPage />);
    expect(screen.getByTestId("mock-assistant-wizard")).toHaveAttribute("data-first", "true");
  });

  // @covers FR-01.73
  it("keeps the first wizard mounted while the initial 404 refreshes after a save", () => {
    presence = "absent";
    availability = { isPending: false, data: { availability: "cli_ready", reason: null } };
    const { rerender } = render(<AssistantWizardPage />);
    const wizard = screen.getByTestId("mock-assistant-wizard");
    presence = "loading";
    rerender(<AssistantWizardPage />);
    expect(screen.getByTestId("mock-assistant-wizard")).toBe(wizard);
    presence = "present";
    rerender(<AssistantWizardPage />);
    expect(screen.getByTestId("mock-assistant-wizard")).toBe(wizard);
    expect(wizard).toHaveAttribute("data-first", "false");
  });

  // @covers FR-01.73
  it("absent with no usable CLI: only the 'not set up' state", () => {
    presence = "absent";
    availability = { isPending: false, isSuccess: true, data: { availability: "absent", reason: "leadwright_not_configured" } };
    render(<AssistantWizardPage />);
    expect(screen.getByTestId("lead-setup-not-installed")).toBeInTheDocument();
    expect(screen.queryByTestId("mock-assistant-wizard")).toBeNull();
  });

  // @covers FR-01.73
  it("absent but the availability could not be asked: a retry, never 'not set up'", () => {
    presence = "absent";
    availability = { isPending: false, isError: true };
    render(<AssistantWizardPage />);
    expect(screen.getByTestId("lead-setup-cli-error")).toBeInTheDocument();
    expect(screen.queryByTestId("lead-setup-not-installed")).toBeNull();
  });

  // @covers FR-01.73
  it("broken: its error, never the wizard and never 'not set up'", () => {
    presence = "broken";
    render(<AssistantWizardPage />);
    expect(screen.getByTestId("lead-setup-broken")).toHaveTextContent("leadwright_state_invalid");
    expect(screen.queryByTestId("mock-assistant-wizard")).toBeNull();
    expect(screen.queryByTestId("lead-setup-not-installed")).toBeNull();
  });
});
