/* "Re-open" of a delivered Shipwright 2.0 change (FR-01.01): its menus, the "New change" dialog and the new change's page. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ITERATE_ACTION, makeFetchMock, renderModal, SAMPLE_ACTIONS } from "./NewIssueModal/__testFixtures";
import { MissionInfoPanel } from "./mission/MissionInfoPanel";
import { EditTaskModal } from "./EditTaskModal";
import { SwReopenHost } from "./SwReopenHost";
import { TaskCard } from "./TaskCard";
import { headerMenuEntries, type HeaderMenuItemsProps } from "./TaskDetailHeader/headerMenuModel";
import * as width from "../../hooks/useWidthClass";
import type { ExternalTask } from "../../lib/externalApi";
import * as reopen from "../../lib/swReopen";
import { queryKeys } from "../../lib/queryKeys";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const ID = "sw:p1:matrix";
const change = (over: Record<string, unknown> = {}) =>
  ({
    taskId: ID, sessionUuid: "", title: "matrix", cwd: "/p", pluginDirs: [], projectId: "p1", state: "done", createdAt: "",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 }, readOnly: true, ...over,
  }) as unknown as ExternalTask;

function card(task: ExternalTask) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(["settings"], {});
  qc.setQueryData(queryKeys.projects.all, [{ id: "p1", settings: { shipwrightVersion: "2.0" } }]);
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><TaskCard task={task} /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("where Re-open is offered", () => {
  for (const size of ["desktop", "phone"] as const) {
    // @covers FR-01.01
    it(`the card menu (${size}) asks for a new change that refers to this one`, async () => {
      if (size === "phone") vi.spyOn(width, "useWidthClass").mockReturnValue("compact");
      const asked = vi.spyOn(reopen, "requestSwReopen").mockImplementation(() => undefined);
      card(change({ swReopen: true }));
      await userEvent.click(screen.getByTestId(`task-card-menu-${ID}`));
      expect(screen.getByTestId(`task-card-sw-reopen-${ID}`)).toHaveTextContent("Re-open");
      await userEvent.click(screen.getByTestId(`task-card-sw-reopen-${ID}`));
      await waitFor(() => expect(asked).toHaveBeenCalledWith({ projectId: "p1", changeId: "matrix", title: "matrix" }));
    });
  }

  // @covers FR-01.01
  it("neither menu has it where the server does not offer it", async () => {
    card(change());
    await userEvent.click(screen.getByTestId(`task-card-menu-${ID}`));
    expect(screen.queryByText("Re-open")).toBeNull();
    const labels = (task: ExternalTask) =>
      headerMenuEntries({ task, showDebug: false } as unknown as HeaderMenuItemsProps).map((e) => e.label);
    expect(labels(change())).toEqual([]);
    expect(labels(change({ swReopen: true }))).toEqual(["Re-open"]);
  });
});

const SW_PROJECT = { id: "p1", name: "two", path: "/two", settings: { shipwrightVersion: "2.0" } };
const REASON = "Change matrix was not found among the project's delivered changes";

function dialog() {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  const base = makeFetchMock({});
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST" && !url.endsWith("/preview")) sent.push({ url, body: JSON.parse(String(init.body)) });
    if (url.endsWith("/sw-changes")) return new Response(JSON.stringify({ error: REASON }), { status: 409 });
    return base(input as never, init as never);
  }) as unknown as typeof fetch;
  renderModal({ action: ITERATE_ACTION, onToast: () => {}, projectsOverride: [SW_PROJECT], initialProjectId: "p1", reopens: { id: "matrix", title: "The matrix" } } as never);
  return sent;
}

const press = async (testId: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(testId));
  });
};
const title = async () => {
  await act(async () => {
    fireEvent.change(screen.getByTestId("new-issue-title-input"), { target: { value: "Again" } });
  });
};

describe("New change that re-opens one", () => {
  // @covers FR-01.01
  it("names it, prefills nothing, sends it and shows the refusal of sw", async () => {
    const sent = dialog();
    expect(screen.getByTestId("new-issue-reopens")).toHaveTextContent("Re-opens The matrix");
    expect((screen.getByTestId("new-issue-title-input") as HTMLInputElement).value).toBe("");
    await title();
    await press("new-issue-launch-btn");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ title: "Again", description: "", reopens: "matrix" });
    expect((await screen.findByTestId("new-issue-error")).textContent).toContain(REASON);
  });

  // @covers FR-01.01
  it("sends no reference once it is dropped", async () => {
    const sent = dialog();
    await press("new-issue-reopens-drop");
    expect(screen.queryByTestId("new-issue-reopens")).toBeNull();
    await title();
    await press("new-issue-launch-btn");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).not.toHaveProperty("reopens");
  });

  // @covers FR-01.01
  it("is kept by Save to Backlog", async () => {
    const sent = dialog();
    await title();
    await press("new-issue-save-btn");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ url: "/api/external/tasks", body: { swReopens: "matrix" } });
  });
});

describe("the page of the new change", () => {
  // @covers FR-01.01
  it("names the change it re-opens and links to it; any other task has no such line", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "missing" }))));
    for (const [over, shown] of [[{ swReopens: "matrix", swReopensTitle: "The matrix" }, "The matrix"], [{ swReopens: "gone" }, "gone"], [{}, null]] as const) {
      const view = render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><MissionInfoPanel task={change(over)} onOpenOutput={() => undefined} /></MemoryRouter>
        </QueryClientProvider>,
      );
      if (shown === null) expect(screen.queryByTestId("env-reopens")).toBeNull();
      else {
        expect(screen.getByTestId("env-reopens")).toHaveTextContent(`Re-opens${shown}`);
        expect(screen.getByRole("link", { name: shown }).getAttribute("href")).toBe(`/tasks/sw:p1:${(over as { swReopens: string }).swReopens}`);
      }
      view.unmount();
    }
  });
});

describe("the open dialog and refetches", () => {
  // @covers FR-01.01
  it("stays, with the typed text, when a refetch of the actions fails or no longer has the action", async () => {
    let answer: () => Response = () => new Response(JSON.stringify(SAMPLE_ACTIONS));
    const base = makeFetchMock({});
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/actions") ? answer() : base(input as never, init as never)));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><SwReopenHost /></MemoryRouter>
      </QueryClientProvider>,
    );
    act(() => reopen.requestSwReopen({ projectId: "p1", changeId: "matrix", title: "matrix" }));
    fireEvent.change(await screen.findByTestId("new-issue-title-input"), { target: { value: "Typed" } });
    for (const next of [
      () => new Response(JSON.stringify({ error: "down" }), { status: 500 }),
      () => new Response(JSON.stringify({ ...SAMPLE_ACTIONS, actions: [] })),
    ]) {
      answer = next;
      await act(() => qc.refetchQueries({ queryKey: ["project-actions", "p1"] }));
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect((screen.getByTestId("new-issue-title-input") as HTMLInputElement).value).toBe("Typed");
    }
    act(() => reopen.closeSwReopen());
  });
});

describe("a saved draft that re-opens one", () => {
  // @covers FR-01.01
  it("shows the same line in its edit dialog and saves the drop", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ task: {}, ...SAMPLE_ACTIONS }));
    }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(["settings"], {});
    qc.setQueryData(queryKeys.projects.all, [SW_PROJECT]);
    const draft = change({ taskId: "t1", state: "draft", readOnly: false, actionId: "new-iterate", swReopens: "gone" });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><EditTaskModal open onOpenChange={() => undefined} task={draft} /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId("new-issue-reopens")).toHaveTextContent("Re-opens gone");
    await press("new-issue-reopens-drop");
    expect(screen.queryByTestId("new-issue-reopens")).toBeNull();
    await press("edit-task-save");
    await waitFor(() => expect(sent).toEqual([{ swReopens: "" }]));
  });
});
