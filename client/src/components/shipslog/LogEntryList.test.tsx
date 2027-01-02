/*
 * LogEntryList (A16) — rows from A02; empty fixture → empty state (zero rows);
 * a run WITH a joined task is a clickable entry into its Mission; a run WITHOUT
 * a joined task is NOT a dead click; gate dots appear only when A02 reports them.
 */

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { LogEntryList } from "./LogEntryList";
import type { RunsResponse, RunDataJoin } from "../../lib/runDataApi";
import type { ExternalTask } from "../../lib/externalApi";

const runsMock = vi.fn<() => { data: RunsResponse | undefined }>();
const tasksMock = vi.fn<() => { data: ExternalTask[] }>();
vi.mock("../../hooks/useRunData", () => ({
  useProjectRuns: () => runsMock(),
}));
vi.mock("../../hooks/useExternalTasks", () => ({
  useExternalTasks: () => tasksMock(),
}));

function run(overrides: Partial<RunDataJoin> = {}): RunDataJoin {
  return {
    runId: "run-1",
    ts: "2026-07-12T10:00:00Z",
    source: "iterate",
    intent: "feature",
    changeType: "feature",
    summary: "add rate-limit headers",
    description: null,
    commit: "abcdef1234567",
    specImpact: "add",
    specImpactRaw: "add",
    affectedFrs: ["FR-01.60", "FR-01.61"],
    newFrs: [],
    tests: { passed: 12, total: 12, skipped: null },
    gates: { derived: true, test: "pass", review: "unknown", security: "unknown" },
    phaseDurations: null,
    campaign: null,
    subIterateId: null,
    ...overrides,
  };
}

function okRuns(runs: RunDataJoin[]): RunsResponse {
  return { status: "ok", runs, runCount: runs.length, gradeTrend: [], pipelinePhaseDurations: [], skippedLines: 0 };
}

function task(runId: string): ExternalTask {
  return {
    taskId: "task-99",
    sessionUuid: "22222222-2222-2222-2222-222222222222",
    title: "t",
    cwd: "/tmp",
    pluginDirs: [],
    projectId: "p1",
    runId,
    state: "done",
    createdAt: "2026-07-12T09:00:00Z",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
  };
}

/** A session (task) with NO joined run — the non-Shipwright / no-runs case. */
function sessionTask(taskId: string, title: string): ExternalTask {
  return {
    taskId,
    sessionUuid: "33333333-3333-3333-3333-333333333333",
    title,
    cwd: "/tmp",
    pluginDirs: [],
    projectId: "p1",
    state: "draft",
    createdAt: "2026-07-15T09:00:00Z",
    launchedAt: "2026-07-15T10:00:00Z",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
  };
}

function Loc() {
  const l = useLocation();
  return <div data-testid="loc">{l.pathname + l.search}</div>;
}

function renderList() {
  return render(
    <MemoryRouter initialEntries={["/projects/p1/log"]}>
      <Routes>
        <Route path="/projects/p1/log" element={<LogEntryList projectId="p1" />} />
        <Route path="/tasks/:taskId" element={<Loc />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  runsMock.mockReset();
  tasksMock.mockReset();
  tasksMock.mockReturnValue({ data: [] });
});

// @covers FR-01.38
describe("LogEntryList", () => {
  it("empty run set → honest empty state, ZERO rows", () => {
    runsMock.mockReturnValue({ data: okRuns([]) });
    renderList();
    expect(screen.getByTestId("shipslog-logbook-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("shipslog-entry-run-1")).toBeNull();
  });

  it("no readable event log (undefined) → empty state, never fabricated rows", () => {
    runsMock.mockReturnValue({ data: undefined });
    renderList();
    expect(screen.getByTestId("shipslog-logbook-empty")).toBeInTheDocument();
  });

  it("empty run set uses the grade/adopt nudge wording", () => {
    runsMock.mockReturnValue({ data: okRuns([]) });
    renderList();
    expect(screen.getByTestId("shipslog-logbook-empty")).toHaveTextContent(
      "No runs yet. Grade or adopt it to open the logbook.",
    );
  });

  it("no runs but sessions present → recent sessions list (non-Shipwright projects)", async () => {
    runsMock.mockReturnValue({ data: okRuns([]) });
    tasksMock.mockReturnValue({ data: [sessionTask("task-a", "Draft the newsletter")] });
    renderList();
    expect(screen.getByTestId("shipslog-sessions")).toBeInTheDocument();
    // NOT the grade/adopt nudge — the log works for custom-action projects.
    expect(screen.queryByTestId("shipslog-logbook-empty")).toBeNull();
    const entry = screen.getByTestId("shipslog-session-task-a");
    expect(entry).toHaveTextContent("Draft the newsletter");
    await userEvent.click(entry);
    expect(screen.getByTestId("loc").textContent).toBe("/tasks/task-a?pane=mission");
  });

  it("runs present → the logbook wins over sessions", () => {
    runsMock.mockReturnValue({ data: okRuns([run()]) });
    tasksMock.mockReturnValue({ data: [task("run-1")] });
    renderList();
    expect(screen.getByTestId("shipslog-logbook")).toBeInTheDocument();
    expect(screen.queryByTestId("shipslog-sessions")).toBeNull();
  });

  it("a run WITH a joined task is a clickable entry that opens the task on Mission", async () => {
    runsMock.mockReturnValue({ data: okRuns([run()]) });
    tasksMock.mockReturnValue({ data: [task("run-1")] });
    renderList();
    const entry = screen.getByTestId("shipslog-entry-run-1");
    expect(entry).toHaveAttribute("data-clickable", "true");
    await userEvent.click(entry);
    expect(screen.getByTestId("loc").textContent).toBe("/tasks/task-99?pane=mission");
  });

  it("a run WITHOUT a joined task is NOT a dead click (non-clickable div)", () => {
    runsMock.mockReturnValue({ data: okRuns([run({ runId: "run-orphan" })]) });
    tasksMock.mockReturnValue({ data: [] }); // no task joins this run
    renderList();
    const entry = screen.getByTestId("shipslog-entry-run-orphan");
    expect(entry).toHaveAttribute("data-clickable", "false");
    expect(entry.tagName).toBe("DIV"); // not a <button>
  });

  it("FR pill shows the first FR + overflow count", () => {
    runsMock.mockReturnValue({ data: okRuns([run()]) });
    renderList();
    expect(screen.getByText("FR-01.60 +1")).toBeInTheDocument();
  });

  it("gate dots render only when A02 reports gate outcomes", () => {
    runsMock.mockReturnValue({ data: okRuns([run({ runId: "r-nogate", gates: null })]) });
    renderList();
    expect(screen.queryByTestId("shipslog-gates-r-nogate")).toBeNull();
  });

  // @covers FR-01.38 — the columns line up because every row has every cell.
  it("renders the same seven cells in a full row and in a row without FR, gates or task", () => {
    runsMock.mockReturnValue({
      data: okRuns([run(), run({ runId: "run-2", affectedFrs: [], gates: null, commit: null })]),
    });
    tasksMock.mockReturnValue({ data: [task("run-1")] });
    renderList();
    const cells = (id: string) => [...screen.getByTestId(`shipslog-entry-${id}`).children].map((c) => c.className);
    expect(cells("run-1")).toEqual(["lb-date", "lb-kind", "lb-title", "lb-fr", "lb-gates", "lb-commit", "lb-chev"]);
    expect(cells("run-2")).toEqual(cells("run-1"));
  });
});

describe("a Shipwright 2.0 log", () => {
  // @covers FR-01.60
  it("opens the change's own task page, with no stored task", () => {
    runsMock.mockReturnValue({ data: okRuns([run({ runId: "a-change" })]) });
    tasksMock.mockReturnValue({ data: [] });
    render(
      <MemoryRouter>
        <LogEntryList projectId="p1" sw />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("shipslog-entry-a-change").getAttribute("data-clickable")).toBe("true");
  });
});

describe("the Review lamp of a Shipwright 2.0 log", () => {
  const gates = { derived: true as const, test: "pass" as const, security: "unknown" as const };
  const lamp = (over: Partial<NonNullable<RunDataJoin["gates"]>>) => {
    runsMock.mockReturnValue({ data: okRuns([run({ gates: { ...gates, review: "unknown", ...over } })]) });
    tasksMock.mockReturnValue({ data: [] });
    renderList();
    return screen.getByTestId("shipslog-gates-run-1").firstElementChild as HTMLElement;
  };

  // @covers FR-01.60
  it("names each step with the task page's label, an unknown step as the core gives it", () => {
    const reviews = [
      { step: "review-code", reviewType: "code", verdict: "approved" },
      { step: "review-later", reviewType: null, verdict: "rejected" },
    ];
    const el = lamp({ review: "fail", reviews });
    const text = "review: fail (Code review: approved, review-later: rejected)";
    expect(el.getAttribute("title")).toBe(text);
    expect(el.textContent).toBe("Review: fail (Code review: approved, review-later: rejected)");
  });

  // @covers FR-01.60
  it("says that none is recorded for an empty list only, and without verdicts reads as a 1.0 log", () => {
    expect(lamp({ reviews: [] }).getAttribute("title")).toBe("review: unknown (no reviews recorded)");
    cleanup();
    const el = lamp({});
    expect(el.getAttribute("title")).toBe("review: unknown");
    expect(el.textContent).toBe("Review: unknown");
  });
});

describe("a Shipwright 2.0 log still being read", () => {
  // @covers FR-01.60
  it("shows its loading state, not that there are no runs", () => {
    runsMock.mockReturnValue({ data: { ...okRuns([]), swPending: true } });
    tasksMock.mockReturnValue({ data: [] });
    render(
      <MemoryRouter>
        <LogEntryList projectId="p1" sw />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("shipslog-logbook-loading")).toBeTruthy();
    expect(screen.queryByTestId("shipslog-logbook-empty")).toBeNull();
  });
});
