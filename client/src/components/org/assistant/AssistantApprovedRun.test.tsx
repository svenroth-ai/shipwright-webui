/*
 * AssistantApprovedRun.test.tsx — "N proposals in a row approved" next to the stage (wake-session WU 9, FR-01.80):
 * the words, nothing for another stage / no count / zero, and that the Stage row keeps exactly its three segments and
 * gains no button or switch.
 */
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { AssistantPageView } from "../../../lib/assistantApi";
import { AssistantApprovedRun, approvedRunText } from "./AssistantApprovedRun";
import { AssistantSettings } from "./AssistantSettings";

function view(over: Partial<AssistantPageView> = {}): AssistantPageView {
  return {
    id: "planner",
    rev: 2,
    name: "Content planner",
    skill: "content-planner",
    reportsTo: null,
    manages: [],
    stage: "proposes",
    status: "active",
    wake: { schedule: "0 8 * * 1-5", event: null, from: null },
    output: "plan",
    approver: null,
    trustsApprover: false,
    approvedInARow: 5,
    readRoots: [],
    writeRoots: [],
    budgetUsd: null,
    finished: [],
    finishedError: null,
    finishedTotal: 0,
    ...over,
  };
}

function renderSettings(v: AssistantPageView) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AssistantSettings view={v} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("AssistantApprovedRun", () => {
  // @covers FR-01.80
  it("reads 5 proposals in a row approved, and 1 proposal in the singular", () => {
    expect(approvedRunText(5)).toBe("5 proposals in a row approved");
    expect(approvedRunText(1)).toBe("1 proposal in a row approved");
    render(<AssistantApprovedRun view={view()} />);
    expect(screen.getByTestId("assistant-approved-run").textContent).toBe("5 proposals in a row approved");
  });

  // @covers FR-01.80
  it("shows nothing for another stage, an unreadable count or zero", () => {
    for (const over of [{ stage: "acts" as const }, { stage: "watches" as const }, { approvedInARow: null }, { approvedInARow: 0 }]) {
      const { unmount } = render(<AssistantApprovedRun view={view(over)} />);
      expect(screen.queryByTestId("assistant-approved-run")).toBeNull();
      unmount();
    }
  });

  // @covers FR-01.80
  it("sits in the Stage row and adds no stage change and no action: the same three segments, no extra button", () => {
    renderSettings(view({ approvedInARow: 50 }));
    const row = screen.getAllByTestId("assistant-setting").find((r) => r.getAttribute("data-setting") === "Stage") as HTMLElement;
    expect(within(row).getByTestId("assistant-approved-run").textContent).toBe("50 proposals in a row approved");
    expect(within(row).queryAllByRole("link")).toHaveLength(0);
    const [watches, proposes, acts, ...otherStages] = within(row).getAllByRole("radio");
    expect(otherStages).toHaveLength(0);
    expect(watches).toHaveAccessibleName("watches");
    expect(proposes).toHaveAccessibleName("proposes");
    expect(acts).toHaveAccessibleName("acts");
    expect(within(row).getByTestId("assistant-stage-proposes").getAttribute("aria-checked")).toBe("true");
    expect(within(row).queryAllByRole("button")).toHaveLength(0);
    expect(within(row).getByTestId("assistant-approved-run").closest("button")).toBeNull();
  });
});
