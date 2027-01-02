/*
 * What the header of a 2.0 change says below itself (FR-01.01): that a stop was asked, or why the change could not be
 * read with "Read again". A 1.0 task has none of it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../../lib/externalApi";
import { MissionTopRow } from "./MissionTopRow";
import { SW_STOPPING_STEP, SW_STOP_REQUESTED } from "./SwHeaderStatus";

vi.mock("../../../hooks/useMissionState", () => ({ useMissionState: () => "running" }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const task = (over: Record<string, unknown> = {}): ExternalTask =>
  ({
    taskId: "sw:p1:a-button", projectId: "p1", title: "A button", sessionUuid: "", cwd: "/p", pluginDirs: [], createdAt: "",
    state: "active", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 }, readOnly: true, ...over,
  }) as ExternalTask;

const page = (shown: ExternalTask) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (t: ExternalTask) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <MissionTopRow task={t} />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(tree(shown));
  return { show: (t: ExternalTask) => view.rerender(tree(t)) };
};
const server = (stop: () => Promise<Response>, read = () => new Response("{}", { status: 200 })) => {
  const calls: string[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/stop")) return (calls.push(url), stop());
    if (url.endsWith("/read")) return (calls.push(url), read());
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  }) as unknown as typeof fetch;
  return calls;
};
const clickStop = async () => {
  fireEvent.pointerDown(screen.getByTestId("task-detail-menu-trigger"), { button: 0 });
  fireEvent.click(await screen.findByText("Stop run after this step"));
};
const requested = () => screen.queryByTestId("task-detail-stop-requested");

describe("a requested stop", () => {
  // @covers FR-01.86
  it("says that the running step is stopping where the chat's Stop ends it", () => {
    server(() => new Promise<Response>(() => {}));
    page(task({ swStopping: true, swStoppingNow: true }));
    expect(requested()?.textContent).toBe(SW_STOPPING_STEP);
  });

  // @covers FR-01.01
  it("is said from the click on, until the change no longer carries it", async () => {
    let answer = (_: Response) => {};
    const calls = server(() => new Promise<Response>((resolve) => (answer = resolve)));
    const { show } = page(task({ swStop: true }));
    expect(requested()).toBeNull();
    await clickStop();
    expect(requested()?.textContent).toBe(SW_STOP_REQUESTED);
    // While it is sent the control is off, so one click is one request.
    fireEvent.pointerDown(screen.getByTestId("task-detail-menu-trigger"), { button: 0 });
    const again = await screen.findByText("Stopping…");
    fireEvent.click(again);
    answer(new Response(JSON.stringify({ message: "The stop takes effect after the current step: x" }), { status: 200 }));
    show(task({ swStop: false, swStopping: true }));
    await waitFor(() => expect(requested()?.textContent).toBe(SW_STOP_REQUESTED));
    expect(screen.queryByTestId("task-detail-menu-trigger")).toBeNull();
    expect(calls).toHaveLength(1);
    show(task({ state: "idle", swStop: false }));
    await waitFor(() => expect(requested()).toBeNull());
  });

  // @covers FR-01.01
  it("is taken back when the server refuses the stop", async () => {
    server(async () => new Response(JSON.stringify({ error: "Commit pending changes before stopping." }), { status: 409 }));
    page(task({ swStop: true }));
    await clickStop();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Commit pending changes before stopping."));
    expect(requested()).toBeNull();
  });
});

describe("a change that cannot be read", () => {
  // @covers FR-01.01
  it("says why and reads again on request; the control waits as long as the server reads", async () => {
    const calls = server(async () => new Response("{}"), () => new Response("{}", { status: 202 }));
    const unread = { state: "idle", swUnavailable: "GitHub cannot be read", swResume: false };
    const { show } = page(task(unread));
    const button = () => screen.getByTestId("task-detail-sw-read-again") as HTMLButtonElement;
    expect(screen.getByTestId("task-detail-sw-unread").textContent).toContain("Shipwright 2.0 status could not be read: GitHub cannot be read");
    expect(screen.queryByTestId("cta-sw-resume")).toBeNull();
    fireEvent.click(button());
    await waitFor(() => expect(calls).toEqual(["/api/external/projects/p1/sw-changes/a-button/read"]));
    show(task({ ...unread, swReading: true }));
    await waitFor(() => expect([button().textContent, button().disabled]).toEqual(["Reading…", true]));
    show(task({ ...unread, swReadError: "The status command failed." }));
    await waitFor(() => expect([button().textContent, button().disabled]).toEqual(["Read again", false]));
    expect(screen.getByRole("alert").textContent).toBe("The status command failed.");
  });

  // @covers FR-01.01
  it("is nothing a 1.0 task ever says", () => {
    server(async () => new Response("{}"));
    page(task({ taskId: "t1", readOnly: undefined, state: "idle", swUnavailable: "x", swStopping: true }));
    expect(requested()).toBeNull();
    expect(screen.queryByTestId("task-detail-sw-unread")).toBeNull();
  });
});
