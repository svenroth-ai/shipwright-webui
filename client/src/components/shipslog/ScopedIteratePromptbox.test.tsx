/*
 * ScopedIteratePromptbox (A16) — brief → plan card → one Go through the EXISTING
 * create+launch path; Cancel creates nothing; unknown plan fields render "—";
 * the action id comes from the manifest, never a hardcoded slash-command.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { ScopedIteratePromptbox } from "./ScopedIteratePromptbox";
import { installViewport } from "../../test/viewport";
import { server } from "../../test/mocks/server";
import type { Project } from "../../types";
import type { ResolvedProjectActions } from "../../lib/externalApi";

const actionsMock = vi.fn<() => { data: ResolvedProjectActions | undefined }>();
vi.mock("../../hooks/useProjectActions", () => ({
  useProjectActions: () => actionsMock(),
}));

const createTaskMock = vi.fn();
const launchMock = vi.fn();
vi.mock("../../lib/externalApi", async (orig) => {
  const actual = await orig<typeof import("../../lib/externalApi")>();
  return {
    ...actual,
    createTask: (...args: unknown[]) => createTaskMock(...args),
    launchExternalTask: (...args: unknown[]) => launchMock(...args),
  };
});

const PROJECT: Project = {
  id: "p1",
  name: "Atlas",
  path: "/tmp/atlas",
  profile: "custom",
  status: "active",
  lastActive: "2026-07-14T00:00:00Z",
  createdAt: "2026-07-14T00:00:00Z",
};

const ACTIONS: ResolvedProjectActions = {
  actions: [
    { id: "new-iterate", label: "New iterate", kind: "external_launch", command_template: "{cd.prefix}claude ..." },
  ],
  phases: [],
  defaults: { autonomy: "guided" },
  preview: { enabled: false, command: null, port: null, ready_path: null, ready_timeout_seconds: null },
  diagnostics: [],
};

function Loc() {
  const l = useLocation();
  return <div data-testid="loc">{l.pathname}</div>;
}

function renderBox() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/projects/p1/log"]}>
        <Routes>
          <Route path="/projects/p1/log" element={<ScopedIteratePromptbox project={PROJECT} />} />
          <Route path="/tasks/:taskId" element={<Loc />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  actionsMock.mockReset();
  actionsMock.mockReturnValue({ data: ACTIONS });
  createTaskMock.mockReset();
  launchMock.mockReset();
  createTaskMock.mockResolvedValue({ taskId: "task-77", sessionUuid: "s", projectId: "p1" });
  launchMock.mockResolvedValue({ task: { taskId: "task-77" }, commands: { copy: "claude ..." } });
});

afterEach(() => {
  vi.useRealTimers();
  sessionStorage.clear();
});

describe("ScopedIteratePromptbox", () => {
  // @covers FR-01.59
  it("auto-focuses the input on load", () => {
    renderBox();
    expect(screen.getByTestId("shipslog-promptbox-input")).toBe(document.activeElement);
  });

  // @covers FR-01.59
  it("brief → Plan it opens a plan card whose unknown fields render '—'", async () => {
    renderBox();
    await userEvent.type(screen.getByTestId("shipslog-promptbox-input"), "add rate-limit headers");
    await userEvent.click(screen.getByTestId("shipslog-promptbox-plan"));
    const card = await screen.findByTestId("shipslog-plan-card");
    // Every unfillable plan field is a dash — never a plausible guess.
    expect(within(card).getByTestId("shipslog-plan-complexity").textContent).toBe("—");
    expect(within(card).getByTestId("shipslog-plan-affected-frs").textContent).toBe("—");
    expect(within(card).getByTestId("shipslog-plan-risk-flags").textContent).toBe("—");
    expect(within(card).getByTestId("shipslog-plan-est-tests").textContent).toBe("—");
  });

  // @covers FR-01.59
  it("Go creates + launches ONCE through the existing path, then navigates to Mission", async () => {
    renderBox();
    await userEvent.type(screen.getByTestId("shipslog-promptbox-input"), "add rate-limit headers");
    await userEvent.click(screen.getByTestId("shipslog-promptbox-plan"));
    await userEvent.click(await screen.findByTestId("shipslog-plan-go"));

    expect(createTaskMock).toHaveBeenCalledTimes(1);
    expect(createTaskMock.mock.calls[0][0]).toMatchObject({
      projectId: "p1",
      cwd: "/tmp/atlas",
      actionId: "new-iterate", // from the manifest, not a hardcoded slash-command
      description: "add rate-limit headers",
    });
    expect(launchMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("loc")).toHaveTextContent("/tasks/task-77");
  });

  // @covers FR-01.59
  it("Cancel closes the plan card and creates NOTHING", async () => {
    renderBox();
    await userEvent.type(screen.getByTestId("shipslog-promptbox-input"), "add rate-limit headers");
    await userEvent.click(screen.getByTestId("shipslog-promptbox-plan"));
    await userEvent.click(await screen.findByTestId("shipslog-plan-cancel"));
    expect(createTaskMock).not.toHaveBeenCalled();
    expect(launchMock).not.toHaveBeenCalled();
  });

  // @covers FR-01.59
  it("disables Go when the project has no iterate action (never hardcodes one)", async () => {
    actionsMock.mockReturnValue({ data: { ...ACTIONS, actions: [] } });
    renderBox();
    await userEvent.type(screen.getByTestId("shipslog-promptbox-input"), "add headers");
    await userEvent.click(screen.getByTestId("shipslog-promptbox-plan"));
    expect(await screen.findByTestId("shipslog-plan-go")).toBeDisabled();
    expect(screen.getByTestId("shipslog-plan-noaction")).toBeInTheDocument();
  });

  // @covers FR-01.38 — on touch an autofocus would throw the keyboard over the page.
  it("does not take the focus on a touch device", () => {
    const restore = installViewport({ width: 390, touch: true });
    try {
      renderBox();
      expect(screen.getByTestId("shipslog-promptbox-input")).not.toHaveFocus();
    } finally {
      restore();
    }
  });

  // @covers FR-01.38 — "no double send" also covers a retry.
  it("a retry after a failed launch launches the same task instead of creating a second one", async () => {
    actionsMock.mockReturnValue({ data: ACTIONS });
    createTaskMock.mockReset().mockResolvedValue({ taskId: "task-7" });
    launchMock.mockReset().mockRejectedValueOnce(new Error("busy")).mockResolvedValue({ commands: {} });
    renderBox();
    await userEvent.type(screen.getByTestId("shipslog-promptbox-input"), "retry me{Enter}");
    await userEvent.click(await screen.findByTestId("shipslog-plan-go"));
    expect(await screen.findByTestId("shipslog-plan-error")).toHaveTextContent("busy");
    await userEvent.click(screen.getByTestId("shipslog-plan-go"));
    expect(createTaskMock).toHaveBeenCalledTimes(1);
    expect(launchMock).toHaveBeenCalledTimes(2);
    expect(launchMock.mock.calls[1][0]).toBe("task-7");
  });

  // @covers FR-01.86
  it("a chat refusal of the launch is shown in words, not as the raw HTTP body", async () => {
    launchMock.mockReset().mockRejectedValue(new Error('HTTP 409 /api/external/tasks/t/launch: {"error":"folder_not_trusted"}'));
    renderBox();
    await userEvent.type(screen.getByTestId("shipslog-promptbox-input"), "do it{Enter}");
    await userEvent.click(await screen.findByTestId("shipslog-plan-go"));
    const shown = await screen.findByTestId("shipslog-plan-error");
    expect(shown).toHaveTextContent("trust");
    expect(shown).not.toHaveTextContent("HTTP 409");
  });

  // @covers FR-01.38
  it("draws no focus ring for the focus given on load, only after the person left the box once", () => {
    installViewport({ width: 1440, touch: false });
    renderBox();
    const box = screen.getByTestId("shipslog-promptbox");
    expect(box).toHaveAttribute("data-quiet");
    fireEvent.blur(screen.getByTestId("shipslog-promptbox-input"));
    expect(box).not.toHaveAttribute("data-quiet");
  });

  // @covers FR-01.38
  it("on touch nothing is focused on load, so a tap shows the ring", () => {
    installViewport({ width: 390, touch: true });
    renderBox();
    expect(screen.getByTestId("shipslog-promptbox")).not.toHaveAttribute("data-quiet");
    expect(screen.getByTestId("shipslog-promptbox-input")).not.toHaveFocus();
  });

  // @covers FR-01.38
  it("creates a new task when the real launch client answers 404 for the first one", async () => {
    // The real client against a real HTTP answer: the error shape is the one the app gets.
    const actual = await vi.importActual<typeof import("../../lib/externalApi")>("../../lib/externalApi");
    launchMock.mockImplementation(actual.launchExternalTask);
    createTaskMock.mockResolvedValueOnce({ taskId: "gone" }).mockResolvedValueOnce({ taskId: "fresh" });
    server.use(
      http.post("*/api/external/tasks/:id/launch", ({ params }) =>
        params.id === "gone"
          ? HttpResponse.json({ error: "Task not found" }, { status: 404 })
          : HttpResponse.json({ commands: {} }),
      ),
    );
    renderBox();
    await userEvent.type(screen.getByTestId("shipslog-promptbox-input"), "retry me{Enter}");
    await userEvent.click(await screen.findByTestId("shipslog-plan-go"));
    expect(await screen.findByTestId("shipslog-plan-error")).toHaveTextContent("HTTP 404");
    await userEvent.click(screen.getByTestId("shipslog-plan-go"));
    expect(await screen.findByTestId("loc")).toHaveTextContent("/tasks/fresh");
    expect(createTaskMock).toHaveBeenCalledTimes(2);
    expect(launchMock.mock.calls.map((c) => c[0])).toEqual(["gone", "fresh"]);
  });

  // @covers FR-01.38
  it.each([
    ["dialog", { width: 1440, touch: false }],
    ["phone sheet", { width: 390, touch: true }],
  ])("keeps the %s open on every close path while a launch is on its way", async (_, viewport) => {
    const restore = installViewport(viewport);
    try {
      let fail: (e: unknown) => void = () => {};
      launchMock.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
      renderBox();
      await userEvent.type(screen.getByTestId("shipslog-promptbox-input"), "retry me{Enter}");
      await userEvent.click(await screen.findByTestId("shipslog-plan-go"));
      const card = screen.getByTestId("shipslog-plan-card");
      expect(screen.getByTestId("shipslog-plan-cancel")).toBeDisabled();
      await userEvent.keyboard("{Escape}");
      await userEvent.click(within(card).getByRole("button", { name: "Close" }));
      // the overlay is the dialog's previous sibling; Radix closes on a pointer down outside
      fireEvent.pointerDown(card.previousElementSibling!);
      fireEvent.click(card.previousElementSibling!);
      expect(screen.getByTestId("shipslog-plan-card")).toBeInTheDocument();

      fail(new Error("busy"));
      expect(await screen.findByTestId("shipslog-plan-error")).toHaveTextContent("busy");
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByTestId("shipslog-plan-card")).not.toBeInTheDocument();
    } finally {
      restore();
    }
  });

  /** Fake timers from before the send, so the patience timer is theirs. */
  async function sendAndHang() {
    vi.useFakeTimers();
    let answer: (v: unknown) => void = () => {};
    launchMock.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    renderBox();
    const input = screen.getByTestId("shipslog-promptbox-input");
    fireEvent.change(input, { target: { value: "slow one" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(screen.getByTestId("shipslog-plan-go"));
    await act(() => vi.advanceTimersByTimeAsync(29_000));
    return () => act(async () => { answer({ commands: {} }); await vi.advanceTimersByTimeAsync(0); });
  }
  const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

  // @covers FR-01.38
  it("lets the card be closed after about 30 s without an answer, and still sends only once", async () => {
    const answer = await sendAndHang();
    pressEscape();
    expect(screen.getByTestId("shipslog-plan-cancel")).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    fireEvent.click(screen.getByTestId("shipslog-plan-cancel"));
    expect(screen.queryByTestId("shipslog-plan-card")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("shipslog-promptbox-plan"));
    expect(screen.getByTestId("shipslog-plan-go")).toBeDisabled();
    fireEvent.click(screen.getByTestId("shipslog-plan-go"));
    expect(createTaskMock).toHaveBeenCalledTimes(1);
    expect(launchMock).toHaveBeenCalledTimes(1);
    // reopened on the same brief: the late answer is wanted again
    await answer();
    expect(screen.getByTestId("loc")).toHaveTextContent("/tasks/task-77");
  });

  // @covers FR-01.38
  it("a late answer after the card was closed does not move the person or start the terminal", async () => {
    const answer = await sendAndHang();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    pressEscape();
    expect(screen.queryByTestId("shipslog-plan-card")).not.toBeInTheDocument();
    await answer();
    expect(screen.queryByTestId("loc")).not.toBeInTheDocument();
    expect(sessionStorage.length).toBe(0);
    // answered: sending is possible again, with the task that already exists
    fireEvent.click(screen.getByTestId("shipslog-promptbox-plan"));
    expect(screen.getByTestId("shipslog-plan-go")).toBeEnabled();
  });
});
