/*
 * VerdictStep.test.tsx — the verdict/finish step's render branches
 * (moved / error / notConfigured / ranOk===false; Finish is frozen since
 * assistant-sessions WU B2). Both hooks are
 * mocked directly (OrgPage.test.tsx's idiom for hook-driven components),
 * not through react-query — the point is VerdictStep's own branching.
 */
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import { VerdictStep } from "./VerdictStep";
import { useLeadwrightVerdict } from "./useLeadwrightVerdict";
import { useLeadwrightCommit } from "./useLeadwrightCommit";
import type { LeadSetupAnswers } from "./types";
import { EMPTY_AUTHORITY_BANDS } from "./types";

vi.mock("./useLeadwrightVerdict");
vi.mock("./useLeadwrightCommit");

const mockedVerdict = vi.mocked(useLeadwrightVerdict);
const mockedCommit = vi.mocked(useLeadwrightCommit);

const COMPLETE_ANSWERS: LeadSetupAnswers = {
  name: "Acme Lead",
  leadId: "acme-lead",
  domain: "billing",
  projectId: "p1",
  projectName: "Project One",
  projectPath: "/abs/p1",
  actionId: "/x",
  slashCommand: "/content-orchestrator",
  cadenceKey: "hourly",
  wakeOnAnswer: false,
  budgetUsd: "50",
  pauseAt: "0.85",
  hardStopAt: "0.95",
  authorityBands: { ...EMPTY_AUTHORITY_BANDS, "Decide alone": "Ship routine content." },
  maxConcurrentTasks: "2",
  model: "balanced",
  escalationTarget: "po-sven",
};

function verdictState(overrides: Partial<ReturnType<typeof useLeadwrightVerdict>> = {}) {
  return {
    loading: false,
    error: false,
    notConfigured: false,
    ranOk: true,
    ok: true,
    reason: null,
    proposalDigest: "digest-1",
    findings: [],
    refetch: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useLeadwrightVerdict>;
}

function commitState(overrides: Partial<ReturnType<typeof useLeadwrightCommit>> = {}) {
  return {
    data: undefined,
    isPending: false,
    mutate: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useLeadwrightCommit>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderStep(answers: LeadSetupAnswers = COMPLETE_ANSWERS) {
  return render(<VerdictStep answers={answers} dispatch={vi.fn()} />);
}

describe("VerdictStep", () => {
  it("blocks Finish and shows the leadwright-unreachable state when not configured", () => {
    mockedVerdict.mockReturnValue(verdictState({ notConfigured: true, ranOk: null, proposalDigest: null }));
    mockedCommit.mockReturnValue(commitState());
    renderStep();
    expect(screen.getByTestId("lead-wizard-leadwright-unreachable")).toBeInTheDocument();
    expect(screen.getByTestId("lead-wizard-finish")).toBeDisabled();
  });

  it("shows the verdict-could-not-run reason and blocks Finish when ranOk is false", () => {
    mockedVerdict.mockReturnValue(verdictState({ ranOk: false, reason: "leadwright checkout is stale" }));
    mockedCommit.mockReturnValue(commitState());
    renderStep();
    expect(screen.getByTestId("lead-wizard-verdict-ran-not-ok")).toHaveTextContent("leadwright checkout is stale");
    expect(screen.getByTestId("lead-wizard-finish")).toBeDisabled();
  });

  it("enables Finish once the verdict ran ok and every path is absolute", () => {
    mockedVerdict.mockReturnValue(verdictState());
    mockedCommit.mockReturnValue(commitState());
    renderStep();
    expect(screen.getByTestId("lead-wizard-finish")).not.toBeDisabled();
  });

  it("blocks Finish on a RED verdict (transport ran, but PreflightResult.ok is false) — external-review fix", () => {
    mockedVerdict.mockReturnValue(
      verdictState({
        ok: false,
        findings: [{ key: "a", layer: "MUSS", satisfied: false, message: "domain must be set" }],
      }),
    );
    mockedCommit.mockReturnValue(commitState());
    renderStep();
    expect(screen.getByTestId("lead-wizard-verdict-not-ok")).toBeInTheDocument();
    expect(screen.getByTestId("lead-wizard-finish")).toBeDisabled();
  });

  it("groups findings by layer under their labelled section", () => {
    mockedVerdict.mockReturnValue(
      verdictState({
        findings: [
          { key: "a", layer: "MUSS", satisfied: false, message: "domain must be set" },
          { key: "b", layer: "advisory", satisfied: true, message: "consider a tighter cadence" },
        ],
      }),
    );
    mockedCommit.mockReturnValue(commitState());
    renderStep();
    expect(screen.getByTestId("lead-wizard-findings-MUSS")).toHaveTextContent("domain must be set");
    expect(screen.getByTestId("lead-wizard-findings-advisory")).toHaveTextContent("consider a tighter cadence");
    expect(screen.queryByTestId("lead-wizard-findings-KANN")).toBeNull();
  });

  // @covers FR-01.71
  it("shows the moved-to-leadwright.json notice after Finish and says nothing was written (WU B2)", () => {
    mockedVerdict.mockReturnValue(verdictState());
    mockedCommit.mockReturnValue(commitState({ data: { kind: "moved", message: "moved to leadwright.json" } }));
    renderStep();
    expect(screen.getByTestId("lead-wizard-commit-moved")).toHaveTextContent("moved to leadwright.json");
    expect(screen.getByTestId("lead-wizard-commit-moved")).toHaveTextContent("Nothing was written");
    expect(screen.getByTestId("lead-wizard-what-will-be-written")).not.toHaveTextContent("org-chart.json");
  });

  // @covers FR-01.71
  it("shows the error message when the request itself failed (rejected mutation, no data)", () => {
    mockedVerdict.mockReturnValue(verdictState());
    mockedCommit.mockReturnValue(commitState({ isError: true } as never));
    renderStep();
    expect(screen.getByTestId("lead-wizard-commit-error")).toHaveTextContent("moved to leadwright.json");
  });

  it("shows a generic error message on kind:error", () => {
    mockedVerdict.mockReturnValue(verdictState());
    mockedCommit.mockReturnValue(
      commitState({ data: { kind: "error", error: { message: "boom" } as never } }),
    );
    renderStep();
    expect(screen.getByTestId("lead-wizard-commit-error")).toBeInTheDocument();
  });

  it("clicking Finish calls commit.mutate with the proposal, charter content and proposal digest", () => {
    mockedVerdict.mockReturnValue(verdictState());
    const mutate = vi.fn();
    mockedCommit.mockReturnValue(commitState({ mutate }));
    renderStep();
    fireEvent.click(screen.getByTestId("lead-wizard-finish"));
    expect(mutate).toHaveBeenCalledTimes(1);
    const arg = mutate.mock.calls[0][0];
    expect(arg.expectedProposalDigest).toBe("digest-1");
    expect(arg.proposal.leadId).toBe("acme-lead");
  });

  it("dispatches back", () => {
    mockedVerdict.mockReturnValue(verdictState());
    mockedCommit.mockReturnValue(commitState());
    const dispatch = vi.fn();
    render(<VerdictStep answers={COMPLETE_ANSWERS} dispatch={dispatch} />);
    fireEvent.click(screen.getByTestId("lead-wizard-back"));
    expect(dispatch).toHaveBeenCalledWith({ t: "back" });
  });
});
