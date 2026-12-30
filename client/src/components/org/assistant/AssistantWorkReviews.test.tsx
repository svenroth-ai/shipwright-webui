import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { AssistantPageView } from "../../../lib/assistantApi";
import type { OrgChartLeadView } from "../../../lib/orgApi";
import { ApiError } from "../../../lib/externalApi";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { fetchAssistantWork, saveReviewRules, type WorkSnapshot } from "../../../lib/workApi";
import { saveSharedSkills } from "../../../lib/sharedSkillApi";
import { AssistantWorkReviews } from "./AssistantWorkReviews";
import { ReviewRulesEditor } from "./ReviewRulesEditor";
import { AssistantSharedSkills } from "./AssistantSharedSkills";

vi.mock("../../../hooks/useOrgChart", () => ({ useOrgChart: vi.fn() }));
vi.mock("../../../lib/workApi", async (original) => ({
  ...(await original<typeof import("../../../lib/workApi")>()),
  fetchAssistantWork: vi.fn(),
  saveReviewRules: vi.fn(),
}));
vi.mock("../../../lib/sharedSkillApi", async (original) => ({
  ...(await original<typeof import("../../../lib/sharedSkillApi")>()),
  saveSharedSkills: vi.fn(),
}));
const view: AssistantPageView = {
  id: "planner",
  rev: 2,
  name: "Planner",
  skill: "planner",
  stage: "proposes",
  status: "active",
  approver: null,
  manages: [],
  reportsTo: null,
  wake: { schedule: null, event: null, from: null },
  output: "Report",
  trustsApprover: false,
  approvedInARow: null,
  readRoots: [],
  writeRoots: [],
  budgetUsd: null,
  finished: [],
  finishedTotal: 0,
  finishedError: null,
};
const writer: OrgChartLeadView = {
  name: "Writer",
  domain: "writing",
  reports_to: null,
  manages: [],
  skill: "writer",
  stage: "acts",
  status: "active",
  output: "Draft",
  wake: { schedule: null, event: null, from: null },
};
const snapshot: WorkSnapshot = {
  rev: 7,
  truncated: false,
  reviewRules: [{ reviewer: "writer", scope: "all", values: [], brief: "Check the report." }],
  assignments: [],
  outputs: [],
};
const mount = (component: React.ReactNode) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {component}
      </QueryClientProvider>
    </MemoryRouter>,
  );
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function chart() {
  vi.mocked(useOrgChart).mockReturnValue({ data: { leads: { writer } } } as unknown as ReturnType<
    typeof useOrgChart
  >);
}

// @covers FR-01.87
it("does not claim work support on an older CLI and preserves the assistant surface", async () => {
  chart();
  vi.mocked(fetchAssistantWork).mockResolvedValue(null);
  mount(<AssistantWorkReviews view={view} />);
  await waitFor(() => expect(screen.queryByText("Loading work and reviews…")).toBeNull());
  expect(screen.queryByTestId("assistant-work-reviews")).toBeNull();
});

// @covers FR-01.87
it("recovers a failed read and saves only the displayed review revision", async () => {
  chart();
  vi.mocked(fetchAssistantWork).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(snapshot);
  vi.mocked(saveReviewRules).mockRejectedValueOnce(new ApiError("conflict", 412, { error: "conflict" }));
  mount(<AssistantWorkReviews view={view} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByTestId("assistant-work-reviews");
  fireEvent.click(screen.getByRole("button", { name: "Configure process" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit review rules" }));
  const editor = screen.getByTestId("review-rules-editor");
  fireEvent.change(within(editor).getByLabelText("Review brief"), {
    target: { value: "Check the exact report." },
  });
  fireEvent.keyDown(within(editor).getByRole("button", { name: "When is this review required?" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Selected file extensions" }));
  fireEvent.change(within(editor).getByLabelText(/File extensions/), { target: { value: ".pdf, svg" } });
  fireEvent.click(within(editor).getByRole("button", { name: "Save review rules" }));
  expect(await within(editor).findByRole("alert")).toHaveTextContent("changed in another tab");
  expect(saveReviewRules).toHaveBeenCalledWith("planner", 7, [
    { reviewer: "writer", scope: "extensions", values: ["pdf", "svg"], brief: "Check the exact report." },
  ]);
  expect(within(editor).getByLabelText("Review brief")).toHaveValue("Check the exact report.");
});

// @covers FR-01.87
it("only closes shared references after a successful explicit save", async () => {
  const original = { name: "guide", sha256: "a".repeat(64) };
  const changed = { name: "guide", sha256: "b".repeat(64) };
  vi.mocked(saveSharedSkills).mockResolvedValue(undefined);
  mount(
    <AssistantSharedSkills
      view={view}
      snapshot={{
        rev: 7,
        available: [changed],
        assigned: [{ ...original, status: "changed" }],
        truncated: false,
        processOutline: [],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit shared skills" }));
  const dialog = screen.getByTestId("shared-skills-editor");
  fireEvent.click(within(dialog).getByRole("button", { name: "Select current version" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Save shared skills" }));
  await waitFor(() => expect(saveSharedSkills).toHaveBeenCalledWith("planner", 7, [changed]));
  await waitFor(() => expect(screen.queryByTestId("shared-skills-editor")).toBeNull());
});

// @covers FR-01.87
it("keeps an unavailable reviewer visible, disallows duplicates and saves the replacement once", async () => {
  const close = vi.fn();
  vi.mocked(saveReviewRules).mockResolvedValue(undefined);
  const reviewRules = [
    ...snapshot.reviewRules,
    { ...snapshot.reviewRules[0], reviewer: "former" },
  ];
  mount(
    <ReviewRulesEditor
      view={view}
      snapshot={{ ...snapshot, reviewRules }}
      close={close}
      people={{
        former: { ...writer, name: "Former", stage: "watches" },
        writer,
        analyst: { ...writer, name: "Analyst" },
      }}
    />,
  );
  const reviewer = screen.getAllByRole("button", { name: "Reviewer" })[1];
  expect(reviewer).toHaveTextContent("Former (unavailable)");
  fireEvent.keyDown(reviewer, { key: "ArrowDown" });
  const item = (name: string) => screen.getByRole("menuitemradio", { name });
  expect(item("Former (unavailable)")).toHaveAttribute("aria-disabled", "true");
  expect(item("Writer")).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(item("Analyst"));
  expect(reviewer).toHaveTextContent("Analyst");
  expect(saveReviewRules).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save review rules" }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(saveReviewRules).toHaveBeenCalledExactlyOnceWith("planner", 7, [
    reviewRules[0], { ...reviewRules[1], reviewer: "analyst" },
  ]);
});

// @covers FR-01.87
it("opens on a completed press and lets Escape dismiss the menu before the draft", async () => {
  const close = vi.fn();
  mount(<ReviewRulesEditor view={view} snapshot={snapshot} people={{ writer }} close={close} />);
  const field = screen.getByRole("button", { name: "Reviewer" });
  const down = () => fireEvent.pointerDown(field, { pointerType: "mouse", button: 0, ctrlKey: false });
  down();
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(field);
  expect(await screen.findByRole("menuitemradio", { name: "Writer" })).toBeChecked();
  down();
  expect(screen.getByRole("menu")).toBeVisible();
  fireEvent.click(field);
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(field);
  fireEvent.keyDown(await screen.findByRole("menu"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: "Escape" });
  expect(close).toHaveBeenCalledTimes(1);
  expect(saveReviewRules).not.toHaveBeenCalled();
});
