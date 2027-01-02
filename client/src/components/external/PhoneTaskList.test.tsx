/*
 * The phone list: rows grouped by board column, in the order the sheet picked,
 * opening the task on a tap but not on a tap on its buttons.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { orderPhoneList } from "./phoneListSort";
import { PhoneTaskList } from "./PhoneTaskList";
import { useScrollHint } from "./useScrollHint";
import type { ExternalTask } from "../../lib/externalApi";

const navigate = vi.fn();
vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }));
vi.mock("../../hooks/useProjects", () => ({ useProjects: () => ({ data: [{ id: "p1", name: "Demo" }] }) }));
// No write runs here; the real hook needs a query client.
vi.mock("../../hooks/useSwCardActions", () => ({ useSwPending: () => undefined }));
vi.mock("./useTaskActions", () => ({
  useTaskActions: (t: ExternalTask) => ({
    menu: <button type="button">menu {t.taskId}</button>,
    primary: <button type="button">launch {t.taskId}</button>,
    dialogs: null,
  }),
}));

const task = (taskId: string, title: string, over: Partial<ExternalTask> = {}) =>
  ({ taskId, title, state: "draft", projectId: "p1", createdAt: `2026-01-0${taskId}T00:00:00Z`, ...over }) as unknown as ExternalTask;

const TASKS = [task("1", "Beta"), task("2", "Alpha"), task("3", "Gamma", { boardColumn: "done", state: "done", projectId: "gone" })];
const LABELS = { backlog: "Backlog", in_progress: "In progress", done: "Done" };
const titles = (region: string) =>
  within(screen.getByRole("region", { name: region })).getAllByTestId(/task-list-title-/).map((el) => el.textContent);

// @covers FR-01.38
describe("PhoneTaskList", () => {
  it("groups by column, newest first, and leaves out an empty column", () => {
    render(<PhoneTaskList tasks={TASKS} labels={LABELS} sort="updated-desc" />);
    expect(titles("Backlog")).toEqual(["Alpha", "Beta"]);
    expect(screen.queryByRole("region", { name: "In progress" })).toBeNull();
    expect(screen.getByTestId("task-list-row-1").textContent).toContain("DemoDraft");
    expect(screen.getByTestId("task-list-row-3").textContent).toContain("goneDone");
  });

  it("opens the task from the row, not from its buttons", () => {
    render(<PhoneTaskList tasks={TASKS} labels={LABELS} sort="title-asc" />);
    navigate.mockClear();
    fireEvent.click(screen.getByText("launch 1"));
    fireEvent.click(screen.getByText("menu 1"));
    fireEvent.keyDown(screen.getByText("menu 1"), { key: "Enter" });
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("task-list-row-1"));
    fireEvent.keyDown(screen.getByTestId("task-list-row-2"), { key: "Enter" });
    expect(navigate.mock.calls).toEqual([["/tasks/1"], ["/tasks/2"]]);
  });

  it("nests no control inside another", () => {
    const { container } = render(<PhoneTaskList tasks={TASKS} labels={LABELS} sort="title-asc" />);
    expect(container.querySelectorAll('button button, [role="button"] button')).toHaveLength(0);
    expect(container.querySelector('[role="button"]')).toBeNull();
    navigate.mockClear();
    fireEvent.click(screen.getByTestId("task-list-open-1"));
    expect(navigate.mock.calls).toEqual([["/tasks/1"]]);
  });

  it("orders the four ways the desktop headers can", () => {
    const newestFirst = [TASKS[1], TASKS[0]];
    const ids = (sort: Parameters<typeof orderPhoneList>[1]) => orderPhoneList(newestFirst, sort).map((t) => t.taskId);
    expect(ids("updated-desc")).toEqual(["2", "1"]);
    expect(ids("updated-asc")).toEqual(["1", "2"]);
    expect(ids("title-asc")).toEqual(["2", "1"]);
    expect(ids("title-desc")).toEqual(["1", "2"]);
  });
});

// @covers FR-01.38
describe("useScrollHint", () => {
  it("says there is more only while content lies below the edge", () => {
    const sizes = { scrollHeight: 300, clientHeight: 100 };
    function Box() {
      const { ref, more } = useScrollHint();
      const attach = (el: HTMLDivElement | null) => {
        if (el) {
          Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => sizes.scrollHeight });
          Object.defineProperty(el, "clientHeight", { configurable: true, get: () => sizes.clientHeight });
        }
        ref(el);
      };
      return <div ref={attach} data-testid="box" data-more={more || undefined} />;
    }
    render(<Box />);
    const box = screen.getByTestId("box");
    expect(box.hasAttribute("data-more")).toBe(true);
    box.scrollTop = 200;
    fireEvent.scroll(box);
    expect(box.hasAttribute("data-more")).toBe(false);
  });
});
