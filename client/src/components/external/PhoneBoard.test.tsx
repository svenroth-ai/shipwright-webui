/*
 * The phone board: one column behind the switch, the filter sheet that drives
 * the same filters as the desktop bar, and the tablet's lane filter.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BoardFilterSheet } from "./BoardFilterSheet";
import { LaneFilterMenu } from "./LaneFilterMenu";
import { PHONE_COLUMN_KEY, PhoneBoard } from "./PhoneBoard";
import type { TaskBoardView } from "./ViewToggle";
import { useBoardFilters } from "../../hooks/useBoardFilters";
import { BOARD_LANES_KEY, getLanePrefs } from "../../lib/boardLanePrefs";
import type { ExternalTask } from "../../lib/externalApi";

vi.mock("./TaskCard", () => ({ TaskCard: ({ task }: { task: ExternalTask }) => <article>{task.title}</article> }));
vi.mock("./TaskBoardBody", () => ({ TaskBoardBody: () => <div data-testid="desktop-body" /> }));
vi.mock("./PhoneTaskList", () => ({ PhoneTaskList: ({ sort }: { sort: string }) => <div data-testid="phone-list">{sort}</div> }));
vi.mock("../../hooks/useTaskStates", () => ({
  useTaskStates: () => ({ data: [{ id: "paused", label: "Paused", color: "amber" }] }),
}));
vi.mock("../../hooks/useOrgChartPresence", () => ({ useOrgChartPresence: () => "present" }));

const task = (taskId: string, over: Partial<ExternalTask>) =>
  ({
    taskId,
    title: `task ${taskId}`,
    state: "draft",
    tags: [],
    createdAt: "2026-01-01T00:00:00Z",
    ...over,
  }) as unknown as ExternalTask;

const TASKS = [
  task("a", { boardColumn: "backlog", tags: ["api"] }),
  task("b", { boardColumn: "in_progress", state: "active", taskStateId: "gone" }),
];

function Harness({ loading = false }: { loading?: boolean } = {}) {
  const [view, setView] = useState<TaskBoardView>("board");
  const filters = useBoardFilters(TASKS);
  return (
    <PhoneBoard
      filters={filters}
      onViewChange={setView}
      view={view}
      isLoading={loading}
      tasksError={false}
      onRetryTasks={() => {}}
      onClearFilters={filters.clearAllFilters}
      onCreate={() => {}}
      projectFiltered={TASKS}
      filteredTasks={filters.filteredTasks}
      noFilterMatches={filters.noFilterMatches}
    />
  );
}

afterEach(() => {
  localStorage.removeItem(BOARD_LANES_KEY);
  sessionStorage.removeItem(PHONE_COLUMN_KEY);
});

// @covers FR-01.38
describe("PhoneBoard", () => {
  it("shows one column and remembers the chosen one", () => {
    const first = render(<Harness />);
    expect(screen.getByText("task a")).toBeTruthy();
    expect(screen.queryByText("task b")).toBeNull();
    fireEvent.click(within(screen.getByTestId("phone-board-columns")).getByRole("radio", { name: /In progress/ }));
    expect(screen.getByText("task b")).toBeTruthy();
    expect(sessionStorage.getItem(PHONE_COLUMN_KEY)).toBe("in_progress");
    first.unmount();
    render(<Harness />);
    expect(screen.getByText("task b")).toBeTruthy();
  });

  it("filters from the sheet and says on the button that something is on", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("phone-board-filter"));
    fireEvent.click(screen.getByTestId("filter-sheet-session-draft"));
    expect(screen.getByTestId("filter-sheet-session-draft").getAttribute("aria-checked")).toBe("true");
    for (const id of ["filter-sheet-claimed", "filter-sheet-hide-campaigns"]) {
      fireEvent.click(screen.getByTestId(id));
      expect(screen.getByRole("checkbox", { name: id.includes("claimed") ? "Only claimed tasks" : /campaigns/i })).toBeChecked();
    }
    expect(getLanePrefs().campaigns.hidden).toBe(true);
    const label = screen.getByTestId("phone-board-filter").getAttribute("aria-label");
    expect(label).toBe("Filters and view (filters active, campaigns hidden)");
    expect(screen.getByTestId("desktop-body")).toBeTruthy();
    fireEvent.click(screen.getByTestId("filter-sheet-clear"));
    expect(screen.getByTestId("filter-sheet-claimed")).not.toBeChecked();
  });

  it("counts a hidden lane in the line, and its Clear brings the lane back", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("phone-board-filter"));
    fireEvent.click(screen.getByTestId("filter-sheet-hide-campaigns"));
    expect(screen.getByTestId("phone-board-active").textContent).toContain("1 filter active");
    // nothing is narrowed: an empty column is not "no match"
    expect(screen.queryByText("No tasks match")).toBeNull();
    fireEvent.click(screen.getByTestId("phone-board-clear"));
    expect(getLanePrefs().campaigns.hidden).toBe(false);
    expect(screen.queryByTestId("phone-board-active")).toBeNull();
    expect(screen.getByTestId("phone-board-filter").hasAttribute("data-active")).toBe(false);
  });

  it("takes each All count from the source the desktop bar uses", () => {
    function Sheeted() {
      const real = useBoardFilters(TASKS);
      // a different number per source, so a mix-up shows
      const filters = {
        ...real,
        statusCounts: { ...real.statusCounts, draft: 3, active: 4 },
        taskStateCounts: new Map([["paused", 5]]),
        leadTagTotal: 9,
      };
      return <BoardFilterSheet open onOpenChange={() => {}} filters={filters} view="board" onViewChange={() => {}} sort="updated-desc" onSortChange={() => {}} />;
    }
    render(<Sheeted />);
    const count = (id: string) => screen.getByTestId(id).querySelector(".filter-count")!.textContent;
    expect(count("filter-sheet-session-all")).toBe("7");
    expect(count("filter-sheet-state-all")).toBe("5");
    expect(count("filter-sheet-tag-all")).toBe("5");
    expect(count("filter-sheet-lead-all")).toBe("9");
  });

  it("names the active filters above the column and clears them there", () => {
    render(<Harness />);
    expect(screen.queryByTestId("phone-board-active")).toBeNull();
    fireEvent.click(screen.getByTestId("phone-board-filter"));
    fireEvent.click(screen.getByTestId("filter-sheet-tag-api"));
    expect(screen.getByTestId("phone-board-active").textContent).toContain("1 filter active");
    expect(screen.getByTestId("phone-board-filter").hasAttribute("data-active")).toBe(true);
    // "All" resets its own group, like the desktop menus
    fireEvent.click(screen.getByTestId("filter-sheet-tag-all"));
    expect(screen.queryByTestId("phone-board-active")).toBeNull();
    fireEvent.click(screen.getByTestId("filter-sheet-tag-api"));
    fireEvent.click(screen.getByTestId("phone-board-clear"));
    expect(screen.getByTestId("filter-sheet-tag-all").getAttribute("aria-checked")).toBe("true");
  });

  it("offers task states, tags and the list view in the sheet", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("phone-board-filter"));
    const sheet = screen.getByTestId("board-filter-sheet");
    expect(sheet.textContent).toContain("Paused");
    fireEvent.click(within(sheet).getByRole("checkbox", { name: /api/ }));
    fireEvent.click(within(screen.getByTestId("filter-sheet-tag-mode")).getByRole("radio", { name: /All of/ }));
    fireEvent.click(within(screen.getByTestId("filter-sheet-view")).getByRole("radio", { name: "List" }));
    expect(screen.getByText("List view")).toBeTruthy();
    expect(screen.getByTestId("phone-list").textContent).toBe("updated-desc");
    fireEvent.click(within(sheet).getByRole("radio", { name: "Title A to Z" }));
    expect(screen.getByTestId("phone-list").textContent).toBe("title-asc");
  });
});

// @covers FR-01.38
describe("LaneFilterMenu", () => {
  it("hides a lane and shows all of them again", async () => {
    const user = userEvent.setup();
    render(<LaneFilterMenu />);
    await user.click(screen.getByTestId("board-lane-filter-trigger"));
    await user.click(screen.getByTestId("board-lane-filter-item-pipelines"));
    expect(getLanePrefs().pipelines.hidden).toBe(true);
    // the menu stays open: the second lane is its own choice
    await user.click(screen.getByTestId("board-lane-filter-item-campaigns"));
    expect([getLanePrefs().pipelines.hidden, getLanePrefs().campaigns.hidden]).toEqual([true, true]);
    if (!screen.queryByTestId("board-lane-filter-item-pipelines")) {
      await user.click(screen.getByTestId("board-lane-filter-trigger"));
    }
    await user.click(screen.getByText("Show all"));
    expect(getLanePrefs().pipelines.hidden).toBe(false);
  });
});

describe("PhoneBoard counts while loading", () => {
  // @covers FR-01.64
  it("shows dashes on the column switch until the tasks have answered", () => {
    render(<Harness loading />);
    const counts = [...document.querySelectorAll(".phone-board-count")].map((n) => n.textContent);
    expect(counts).toEqual(["–", "–", "–"]);
  });
});
