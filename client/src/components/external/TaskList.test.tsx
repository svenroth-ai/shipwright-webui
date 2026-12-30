/*
 * Tests for TaskList — focus on the v0.4.2 phase-column rendering.
 *
 * The list view used to render `—` for every task in the Phase column
 * (pre-fix the Phase chip was deferred behind ADR-045). This suite
 * verifies the column now uses the same source-priority chain as
 * TaskCard / TaskDetailHeader.
 */

import { describe, it, expect } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { useRef } from "react";
import { useListKeyboardNav } from "../../hooks/useListKeyboardNav";

import { server } from "../../test/mocks/server";
import { TaskList } from "./TaskList";
import type { ExternalTask } from "../../lib/externalApi";

function baseTask(overrides: Partial<ExternalTask> = {}): ExternalTask {
  return {
    taskId: "task-1",
    sessionUuid: "11111111-1111-1111-1111-111111111111",
    title: "Audit drift",
    cwd: "/tmp/project",
    pluginDirs: [],
    projectId: "project-001",
    state: "draft",
    createdAt: "2026-04-26T10:00:00Z",
    inbox: {
      pendingToolUseIds: [],
      dismissedToolUseIds: [],
      lastProcessedByteOffset: 0,
    },
    ...overrides,
  };
}

function renderList(tasks: ExternalTask[]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TaskList tasks={tasks} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("TaskList — title column width (iterate tablet-view-polish AC-4)", () => {
  it("title column is greedy (w-full) so it stays the widest column at small resolutions", () => {
    renderList([baseTask({ taskId: "t-w", title: "A long enough task title" })]);
    // The greedy `width:100%` column absorbs the remaining row width while the
    // whitespace-nowrap content columns size to their content → title widest.
    const titleHeader = screen.getByTestId("task-list-header-title");
    expect(titleHeader.className).toContain("w-full");
    const titleCell = screen.getByTestId("task-list-cell-t-w-title");
    expect(titleCell.className).toContain("w-full");
    // Sibling content columns must NOT be greedy (else they'd fight the title).
    expect(screen.getByTestId("task-list-header-state").className).not.toContain(
      "w-full",
    );
    expect(screen.getByTestId("task-list-header-updated").className).not.toContain(
      "w-full",
    );
  });
});

// @covers FR-01.38
describe("TaskList — the row's Launch is the card's button", () => {
  it("shows the primary-teal, labelled Launch of a card and keeps the Commit column from tablet width", () => {
    renderList([baseTask({ taskId: "t-launch", state: "draft" })]);
    const btn = screen.getByTestId("terminal-launch-solid-launch");
    expect(btn).toHaveAttribute("data-tone", "primary");
    expect(btn).toHaveTextContent("Launch");
    expect(screen.getByTestId("task-list-header-commit").className).toContain("md:table-cell");
  });
});

// @covers FR-01.38
describe("TaskList — a row is one Tab stop, its title link", () => {
  it("has no role=button row, no nested control, and the title is the only link", () => {
    renderList([baseTask({ taskId: "t-one", state: "draft" })]);
    const row = screen.getByTestId("task-list-row-t-one");
    expect(row.hasAttribute("role")).toBe(false);
    expect(row.hasAttribute("tabindex")).toBe(false);
    expect(row.querySelectorAll('[role="button"] button')).toHaveLength(0);
    const links = row.querySelectorAll("a[href]");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/tasks/t-one");
    expect(links[0]).toHaveAttribute("data-testid", "task-list-link-t-one");
    expect(links[0].contains(screen.getByTestId("task-list-title-t-one"))).toBe(true);
  });
});

describe("TaskList — default sort order (iterate board-sort-last-modified)", () => {
  function rowIds(): (string | null)[] {
    return Array.from(
      document.querySelectorAll('[data-testid^="task-list-row-"]'),
    ).map((el) => el.getAttribute("data-testid"));
  }

  it("AC-2: defaults to newest-modified first with no header interaction", () => {
    renderList([
      baseTask({ taskId: "old", lastJsonlSeenMtimeMs: 1_000 }),
      baseTask({ taskId: "new", lastJsonlSeenMtimeMs: 9_000 }),
      baseTask({ taskId: "mid", lastJsonlSeenMtimeMs: 5_000 }),
    ]);
    expect(rowIds()).toEqual([
      "task-list-row-new",
      "task-list-row-mid",
      "task-list-row-old",
    ]);
  });

  it("AC-2: clicking the Updated header toggles to oldest-first", () => {
    renderList([
      baseTask({ taskId: "old", lastJsonlSeenMtimeMs: 1_000 }),
      baseTask({ taskId: "new", lastJsonlSeenMtimeMs: 9_000 }),
    ]);
    const btn = screen
      .getByTestId("task-list-header-updated")
      .querySelector("button");
    fireEvent.click(btn!);
    expect(rowIds()).toEqual(["task-list-row-old", "task-list-row-new"]);
  });

  it("AC-4: equal timestamps break by taskId ascending (deterministic)", () => {
    renderList([
      baseTask({ taskId: "zebra", lastJsonlSeenMtimeMs: 1_000 }),
      baseTask({ taskId: "alpha", lastJsonlSeenMtimeMs: 1_000 }),
    ]);
    expect(rowIds()).toEqual(["task-list-row-alpha", "task-list-row-zebra"]);
  });
});

describe("TaskList — phase column (v0.4.2)", () => {
  it("renders the phase badge when task.phase + task.phaseLabel are persisted", () => {
    renderList([
      baseTask({
        taskId: "t-with-phase",
        phase: "compliance",
        phaseLabel: "Compliance",
      }),
    ]);
    const badge = screen.getByTestId("task-list-phase-t-with-phase");
    expect(badge.textContent).toContain("Compliance");
    expect(badge.dataset.phase).toBe("compliance");
    expect(badge.dataset.phaseSource).toBe("task");
  });

  it("falls back to title-keyword derivation when persisted phase is missing", () => {
    renderList([
      baseTask({
        taskId: "t-fallback",
        title: "Build login flow",
      }),
    ]);
    const badge = screen.getByTestId("task-list-phase-t-fallback");
    expect(badge.textContent).toContain("Build");
    expect(badge.dataset.phase).toBe("build");
    expect(badge.dataset.phaseSource).toBe("title-fallback");
  });

  it("renders the em-dash placeholder when neither phase nor title-fallback resolves", () => {
    renderList([
      baseTask({
        taskId: "t-no-phase",
        title: "Random title",
      }),
    ]);
    expect(screen.queryByTestId("task-list-phase-t-no-phase")).toBeNull();
    // Em-dash placeholder still inside the cell so column width stays stable.
    const cell = screen.getByTestId("task-list-cell-t-no-phase-phase");
    expect(cell.textContent).toContain("—");
  });

  it("v0.4.1 word-boundary fix: webui in title does NOT trigger Design", () => {
    renderList([
      baseTask({
        taskId: "t-webui",
        title: "WebUI Repo Adopten",
      }),
    ]);
    const badge = screen.getByTestId("task-list-phase-t-webui");
    expect(badge.dataset.phase).toBe("adopt");
    expect(badge.textContent).toContain("Adopt");
  });
});

describe("TaskList — title-column truncation (no right-cutoff regression)", () => {
  // Sven UAT 2026-06-12: the table was clipped on the right (Commit/Updated/
  // Actions columns disappeared) because the Title cell is `whitespace-nowrap`
  // (truncate) — in an auto-layout table that lets the Title column grow to its
  // full content width, pushing the table past the container, where the
  // wrapper's `overflow-hidden` clipped the overflow. The fix caps the Title
  // cell with `max-w-0` so the column absorbs leftover width and ellipsizes
  // instead of overflowing. This pins the truncation affordance.
  it("Title cell carries max-w-0 + a truncating title span", () => {
    renderList([
      baseTask({
        taskId: "t-long",
        title:
          "Fix for Consolidate 3 repo-root resolvers into lib/repo_root.py (events_log.resolve_main_repo_root is in the wrong module)",
      }),
    ]);
    const cell = screen.getByTestId("task-list-cell-t-long-title");
    expect(cell.className).toMatch(/\bmax-w-0\b/);
    const title = screen.getByTestId("task-list-title-t-long");
    expect(title.className).toContain("truncate");
  });
});

describe("TaskList — state word (FR-01.38)", () => {
  // Keep the historical test ID; the shared badge now formats its own label.
  // @covers FR-01.38
  it("shows the state word unchanged inside the word span the touch capital letter hooks onto", () => {
    renderList([baseTask({ taskId: "t-st", state: "awaiting_external_start" })]);
    const pill = screen.getByTestId("session-state");
    expect(pill.getAttribute("data-state")).toBe("awaiting_external_start");
    expect(pill.textContent).toBe("Awaiting launch");
    expect(pill.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
});

describe("TaskList — j/k quick actions (FR-01.38, FR-01.65)", () => {
  // The row's title link is the j/k item; its Launch lives in the row, so `l` must still launch the selected row.
  // @covers FR-01.38
  it("j selects a row's title link and l clicks that row's Launch", async () => {
    // The click really launches: answer it here, or the request fails after jsdom is gone ("window is not defined").
    const launched: unknown[] = [];
    server.use(
      http.post("*/api/external/tasks/:id/launch", ({ params }) => {
        launched.push(params.id);
        return HttpResponse.json({ error: "invented" }, { status: 409 });
      }),
    );
    function Harness() {
      const ref = useRef<HTMLDivElement | null>(null);
      useListKeyboardNav({ containerRef: ref, itemSelector: "[data-nav-item]", enabled: true });
      return (
        <div ref={ref}>
          <TaskList tasks={[baseTask({ taskId: "t-kb1" }), baseTask({ taskId: "t-kb2", title: "Second" })]} />
        </div>
      );
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Harness />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const clicked: string[] = [];
    for (const id of ["t-kb1", "t-kb2"]) {
      screen.getByTestId(`task-list-launch-${id}`).addEventListener("click", () => clicked.push(id), true);
    }
    const press = (key: string) => {
      const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      document.body.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    press("j");
    expect(document.querySelector('[data-nav-selected="true"]')).toBe(screen.getByTestId("task-list-link-t-kb1"));
    press("j");
    expect(document.querySelector('[data-nav-selected="true"]')).toBe(screen.getByTestId("task-list-link-t-kb2"));
    expect(press("l")).toBe(true);
    expect(clicked).toEqual(["t-kb2"]);
    await waitFor(() => expect(launched).toEqual(["t-kb2"]));
    await waitFor(() => expect(qc.isMutating()).toBe(0));
  });
});
