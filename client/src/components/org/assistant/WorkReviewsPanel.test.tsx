import { changeMenuOrInput } from "../../../test/changeMenuOrInput";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { saveWorkPlan, type ProcessStep, type WorkSnapshot } from "../../../lib/workApi";
import { WorkReviewsPanel } from "./WorkReviewsPanel";
import { SharedSkillPicker } from "./SharedSkillPicker";

vi.mock("../../../lib/workApi", async (original) => ({
  ...(await original<typeof import("../../../lib/workApi")>()),
  saveWorkPlan: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const view: AssistantPageView = {
  id: "planner",
  rev: 7,
  name: "Planner",
  skill: "planner",
  stage: "proposes",
  status: "active",
  approver: null,
  manages: [],
  reportsTo: null,
  wake: { schedule: null, event: null, from: null },
  output: "Card",
  trustsApprover: false,
  approvedInARow: null,
  readRoots: [],
  writeRoots: [],
  budgetUsd: null,
  finished: [],
  finishedTotal: 0,
  finishedError: null,
};
const at = "2026-12-28T12:00:00Z";
const first: ProcessStep = {
  assistant: "writer",
  capability: "draft",
  role: "create",
  scope: "all",
  values: [],
};
const second: ProcessStep = {
  assistant: "designer",
  capability: "inspect",
  role: "check",
  scope: "all",
  values: [],
};
const final: ProcessStep = {
  assistant: "you",
  capability: "operator-decision",
  role: "final",
  scope: "all",
  values: [],
};
const work: WorkSnapshot = {
  rev: 7,
  truncated: false,
  reviewRules: [],
  assignments: [],
  outputs: [
    {
      id: "v1",
      groupId: "card",
      versionNumber: 1,
      output: {
        assistant: "planner",
        name: "Card",
        status: "proposed",
        at,
        version: { kind: "file", bytes: 2, sha256: "a".repeat(64) },
      },
      integrity: "changed",
      reviews: [],
      blocked: ["superseded"],
    },
    {
      id: "v2",
      groupId: "card",
      versionNumber: 2,
      output: {
        assistant: "planner",
        name: "Card",
        status: "proposed",
        at,
        version: { kind: "file", bytes: 3, sha256: "b".repeat(64) },
      },
      integrity: "current",
      reviews: [],
      blocked: [],
      itemId: "item",
      next: "you",
    },
  ],
  workPlan: [first, final],
  capabilities: [
    {
      assistant: "writer",
      skill: "writer",
      capabilities: [{ id: "draft", name: "Draft" }],
    },
    {
      assistant: "designer",
      skill: "design",
      capabilities: [{ id: "inspect", name: "Inspect" }],
    },
    {
      assistant: "you",
      skill: "operator",
      capabilities: [{ id: "operator-decision", name: "Final decision" }],
    },
  ],
  runs: [
    {
      id: "run",
      owner: "planner",
      at,
      brief: "Current card review",
      status: "open",
      outputId: "v2",
      steps: [
        { ...first, status: "done" },
        { ...final, status: "waiting" },
      ],
    },
  ],
};
const names = (id: string) =>
  ({ planner: "Planner", writer: "Writer", designer: "Designer", you: "You" })[id] ?? id;
function open(snapshot = work) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <WorkReviewsPanel
          view={view}
          work={snapshot}
          nameOf={names}
          finalLabel="Final decision"
          onEditRules={vi.fn()}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

// @covers FR-01.87
describe("assistant work and reviews", () => {
  it("switches version history without borrowing another version's recorded process or approval action", () => {
    open();
    fireEvent.click(screen.getByText("Work brief", {exact:true}));
    expect(screen.getByText("Current card review")).toBeVisible();
    expect(screen.getByRole("link", { name: "Review in Inbox" })).toBeVisible();
    fireEvent.click(screen.getByText("Version history", {exact:true}));
    changeMenuOrInput(screen.getByLabelText("View version"), {
      target: { value: "v1" },
    });
    expect(screen.queryByText("Current card review")).toBeNull();
    expect(screen.queryByRole("link", { name: "Review in Inbox" })).toBeNull();
    expect(screen.getByText("A later version replaced this submission.")).toBeVisible();
  });
  it("adds a combined role and capability before final, and preserves draft on conflict", async () => {
    vi.mocked(saveWorkPlan).mockRejectedValueOnce(new ApiError("conflict", 412, { error: "conflict" }));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Configure process" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit process" }));
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    const choice = screen.getByLabelText("Choose a step");
    fireEvent.click(choice);
    const option = screen.getAllByRole("menuitemradio").find(row => row.textContent === "Designer · Inspect" && row.closest('[role="group"]')?.textContent?.startsWith("Check"))!;
    fireEvent.click(option);
    fireEvent.click(screen.getByRole("button", { name: "Save process" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("changed in another tab");
    expect(saveWorkPlan).toHaveBeenCalledWith("planner", 7, [first, second, final]);
    expect(screen.getByText("Check · Inspect")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save process" })).toBeDisabled();
  });
  it("keeps nested work, reviews, historical approval and partial history independently visible", () => {
    const assignment = {
      id: "a",
      owner: "planner",
      assignee: "writer",
      brief: "Draft card",
      status: "returned" as const,
      at,
      messages: 4,
      corrections: 1,
      attempts: 0,
      outputId: "v2",
      taskId: "task-1",
      next: "you",
      itemId: "assignment-item",
    };
    const child = {
      ...assignment,
      id: "b",
      parent: "a",
      assignee: "designer",
      owner: "writer",
      status: "closed" as const,
      progress: "Layout complete",
      itemId: undefined,
    };
    const approved = {
      ...work.outputs[1],
      id: "other",
      groupId: "other",
      integrity: "reference" as const,
      output: {
        ...work.outputs[1].output,
        name: "Venue note",
        status: "approved" as const,
        approvedBy: "you",
        reason: "Checked",
      },
      reviews: [
        {
          id: "review",
          reviewer: "designer",
          required: true,
          brief: "Inspect layout",
          status: "passed" as const,
          feedback: "Readable at both sizes",
          at,
        },
      ],
      next: undefined,
    };
    open({
      ...work,
      truncated: true,
      assignments: [assignment, child],
      outputs: [...work.outputs, approved],
    });
    expect(screen.getByText("Showing part of the work history.")).toBeVisible();
    expect(screen.getByText("Reference approved")).toBeVisible();
    expect(screen.getByText("Layout complete")).toBeVisible();
    expect(screen.getByRole("link", { name: "Review assignment in Inbox" })).toBeVisible();
    expect(screen.getAllByRole("link", { name: "Open task" }).length).toBe(2);
    fireEvent.click(screen.getByText("Required reviews", {exact:true}));
    expect(screen.getAllByText("Readable at both sizes").some(node=>node.closest("details[open]"))).toBe(true);
    changeMenuOrInput(screen.getByLabelText("Choose work"), {
      target: { value: "card" },
    });
    expect(screen.getByText("Version 2 · File matches this version")).toBeVisible();
  });

  it("validates conditional filters and saves a plan after editing an intermediate step", async () => {
    vi.mocked(saveWorkPlan).mockResolvedValue(undefined);
    open({ ...work, workPlan: [first, second, final] });
    fireEvent.click(screen.getByRole("button", { name: "Configure process" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit process" }));
    fireEvent.click(screen.getByText("Check · Inspect"));
    const when = screen.getByLabelText("When");
    changeMenuOrInput(when, { target: { value: "extensions" } });
    changeMenuOrInput(screen.getByLabelText("Values (comma-separated)"), {
      target: { value: "svg, svg" },
    });
    expect(
      screen.getByText("Enter unique file extensions or result types, separated by commas."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Save process" })).toBeDisabled();
    changeMenuOrInput(screen.getByLabelText("Values (comma-separated)"), {
      target: { value: ".svg, pdf" },
    });
    expect(screen.getByRole("button", { name: "Save process" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Save process" }));
    await waitFor(() =>
      expect(saveWorkPlan).toHaveBeenCalledWith("planner", 7, [
        first,
        { ...second, scope: "extensions", values: ["svg", "pdf"] },
        final,
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save process" })).toBeNull());
  });

  it("explains unavailable creators and missing final approvers and lets the user close the chooser", () => {
    const { unmount } = open({ ...work, workPlan: [], capabilities: [] });
    fireEvent.click(screen.getByRole("button", { name: "Configure process" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit process" }));
    expect(screen.getByText(/No eligible creator/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Add step" })).toBeDisabled();
    unmount();
    open({
      ...work,
      workPlan: [first],
      capabilities: work.capabilities?.filter((cap) => cap.assistant !== "you"),
    });
    fireEvent.click(screen.getByRole("button", { name: "Configure process" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit process" }));
    expect(screen.getByText(/configured approver is unavailable/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    expect(screen.queryByRole("group", { name: "Final decision" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close chooser" }));
    expect(screen.getByText("Create · Draft")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save process" })).toBeDisabled();
  });
  it("shows the planned next action before an output and opens the existing work activity", () => {
    open({ ...work, outputs: [], runs: [], assignments: [] });
    expect(screen.getByText("Ready for work")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "View planned process" }));
    expect(screen.getByText("Planned process")).toBeVisible();
  });
  it("guides a stale planned process back to review and save", () => {
    open({
      ...work,
      outputs: [],
      runs: [],
      assignments: [],
      planCurrent: false,
    });
    expect(screen.queryByText("Ready for work")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Review planned process" }));
    expect(screen.getByText(/A skill or process has changed/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit process" }));
    expect(screen.getByRole("button", { name: "Save process" })).toBeEnabled();
  });

  it("requires an explicit current digest when a shared reference changes", () => {
    const old = { name: "guide", sha256: "a".repeat(64) };
    const current = { name: "guide", sha256: "b".repeat(64) };
    const change = vi.fn();
    render(
      <SharedSkillPicker
        ownSkill="own"
        snapshot={{
          available: [current, { name: "own", sha256: "c".repeat(64) }],
          assigned: [{ ...old, status: "changed" }],
          processOutline: [],
          truncated: false,
        }}
        selected={[old]}
        onChange={change}
      />,
    );
    expect(screen.getByText(/Source changed/)).toBeVisible();
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Select current version" }));
    expect(change).toHaveBeenCalledWith([current]);
    expect(screen.queryByRole("option", { name: "own" })).toBeNull();
  });
});
