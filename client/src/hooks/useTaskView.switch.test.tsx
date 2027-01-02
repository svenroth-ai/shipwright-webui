/*
 * useTaskView and the per-task switch (FR-01.86 unit 4: AC-2, AC-4, AC-5, AC-8, AC-9; R-2, R-10).
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./useSettings", () => ({ useSettings: vi.fn() }));
import { useSettings } from "./useSettings";
import { useTaskView } from "./useTaskView";
import { detailKey } from "./useExternalTasks";
import type { ExternalTask } from "../lib/externalApi";

const base = { taskId: "t1", sessionUuid: "u", title: "T", cwd: "/x", state: "draft", projectId: "p" } as unknown as ExternalTask;
const settings = (v: unknown) => (useSettings as unknown as ReturnType<typeof vi.fn>).mockReturnValue(v);
const chatSetting = () => settings({ data: { taskView: "chat" }, isError: false });

let qc: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
const fetchMock = vi.fn();
const reply = (status: number, body: object) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("the view follows the stored field", () => {
  // @covers FR-01.86
  it("a task with view terminal opens as a terminal although Settings say chat", () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView({ ...base, view: "terminal" }), { wrapper });
    expect(result.current.view).toBe("terminal");
    expect(result.current.canSwitch).toBe(true);
  });

  // @covers FR-01.86
  it("follows a change of the field in both directions without a reload", () => {
    chatSetting();
    const { result, rerender } = renderHook(({ t }) => useTaskView(t), { wrapper, initialProps: { t: base } });
    expect(result.current.view).toBe("chat");
    rerender({ t: { ...base, view: "terminal" } });
    expect(result.current.view).toBe("terminal");
    expect(result.current.settingChanged).toBe(false);
    rerender({ t: base });
    expect(result.current.view).toBe("chat");
  });

  // @covers FR-01.86
  it("Settings terminal offers no switch and nothing differs from today", () => {
    settings({ data: { taskView: "terminal" }, isError: false });
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    expect(result.current.view).toBe("terminal");
    expect(result.current.canSwitch).toBe(false);
  });

  // @covers FR-01.86
  it("a task the chat cannot run offers no switch", () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView({ ...base, runtime: "codex", codexIntegrationMode: "codextender" } as ExternalTask), { wrapper });
    expect(result.current.canSwitch).toBe(false);
  });

  // @covers FR-01.86
  it("there is no client-only fallback any more: a refused switch leaves the chat and shows the problem", async () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    expect("fallBackToTerminal" in result.current).toBe(false);
    reply(409, { error: "chat_still_running" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(result.current.view).toBe("chat");
    expect(result.current.viewProblem).toBeTruthy();
  });

  // @covers FR-01.86
  it("a setting that changes after mount still asks for a reload, and only when the shown view would differ", () => {
    chatSetting();
    const { result, rerender } = renderHook(() => useTaskView(base), { wrapper });
    settings({ data: { taskView: "terminal" }, isError: false });
    rerender();
    expect(result.current.settingChanged).toBe(true);
    // a task already switched to the terminal shows the same either way: no notice
    chatSetting();
    const sw = renderHook(() => useTaskView({ ...base, view: "terminal" }), { wrapper });
    settings({ data: { taskView: "terminal" }, isError: false });
    sw.rerender();
    expect(sw.result.current.settingChanged).toBe(false);
  });
});

describe("switchView", () => {
  // @covers FR-01.86
  it("posts the route, writes the returned task into the cache and the pane follows only after the 200", async () => {
    chatSetting();
    qc.setQueryData(detailKey("t1"), base);
    const { result } = renderHook(() => useTaskView(qc.getQueryData<ExternalTask>(detailKey("t1"))), { wrapper });
    reply(200, { task: { ...base, view: "terminal" } });
    let ok = false;
    await act(async () => { ok = (await result.current.switchView?.("terminal")) ?? false; });
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("/api/external/tasks/t1/view", expect.objectContaining({ method: "POST", body: JSON.stringify({ view: "terminal" }) }));
    expect(qc.getQueryData<ExternalTask>(detailKey("t1"))?.view).toBe("terminal");
  });

  // @covers FR-01.86
  it("a confirmation request opens the inline question; confirming sends confirm true", async () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    reply(409, { error: "view_switch_needs_confirm", running: "answer" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(result.current.confirmFor).toEqual({ to: "terminal", running: "answer" });
    expect(result.current.viewProblem).toBeNull();
    reply(200, { task: { ...base, view: "terminal" } });
    await act(async () => { await result.current.switchView?.("terminal", true); });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/external/tasks/t1/view", expect.objectContaining({ body: JSON.stringify({ view: "terminal", confirm: true }) }));
    expect(result.current.confirmFor).toBeNull();
  });

  // @covers FR-01.86
  it("a refusal names the reason, leaves the view and is cleared by the next attempt", async () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView({ ...base, view: "terminal" }), { wrapper });
    reply(409, { error: "terminal_still_running" });
    await act(async () => { expect(await result.current.switchView?.("chat")).toBe(false); });
    expect(result.current.viewProblem).toMatch(/terminal session did not stop/i);
    expect(result.current.view).toBe("terminal");
    reply(200, { task: base });
    await act(async () => { await result.current.switchView?.("chat"); });
    expect(result.current.viewProblem).toBeNull();
  });

  // @covers FR-01.86
  it("a 409 that carries the stored task makes the page follow it (chat_still_running)", async () => {
    chatSetting();
    qc.setQueryData(detailKey("t1"), base);
    const { result } = renderHook(() => useTaskView(qc.getQueryData<ExternalTask>(detailKey("t1"))), { wrapper });
    reply(409, { error: "chat_still_running", task: { ...base, view: "terminal" } });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(qc.getQueryData<ExternalTask>(detailKey("t1"))?.view).toBe("terminal");
    expect(result.current.viewProblem).toMatch(/did not stop in time/i);
  });

  // @covers FR-01.86
  it("a network failure is a line, never a throw", async () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await act(async () => { expect(await result.current.switchView?.("terminal")).toBe(false); });
    expect(result.current.viewProblem).toMatch(/connection/i);
  });

  // @covers FR-01.86
  it("one switch at a time: a second call while one is in flight does nothing", async () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    let release: (r: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => { release = r; }));
    let first: Promise<boolean> | undefined;
    act(() => { first = result.current.switchView?.("terminal"); });
    await waitFor(() => expect(result.current.switching).toBe(true));
    let second = true;
    await act(async () => { second = (await result.current.switchView?.("terminal")) ?? true; });
    expect(second).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release(new Response(JSON.stringify({ task: { ...base, view: "terminal" } }), { status: 200 }));
    await act(async () => { await first; });
    expect(result.current.switching).toBe(false);
  });

  // @covers FR-01.86
  it("a pending auto-launch of the view being left is dropped, never dispatched into the other view", async () => {
    chatSetting();
    sessionStorage.setItem("webui:pending-auto-launch:t1", JSON.stringify({ commands: { powershell: "a", cmd: "b", posix: "c" }, ts: Date.now() }));
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    reply(200, { task: { ...base, view: "terminal" } });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(sessionStorage.getItem("webui:pending-auto-launch:t1")).toBeNull();
  });

  // @covers FR-01.86
  it("after a switch to the chat the just-left-terminal flag is set (R-1)", async () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView({ ...base, view: "terminal" }), { wrapper });
    expect(result.current.justLeftTerminal).toBe(false);
    reply(200, { task: base });
    await act(async () => { await result.current.switchView?.("chat"); });
    expect(result.current.justLeftTerminal).toBe(true);
  });

  // @covers FR-01.86
  it("item 10: the pending auto-launch stays on a needs-confirm, a refusal and a network failure, and goes only after an ok", async () => {
    chatSetting();
    const key = "webui:pending-auto-launch:t1";
    const put = () => sessionStorage.setItem(key, JSON.stringify({ commands: { powershell: "a", cmd: "b", posix: "c" }, ts: Date.now() }));
    put();
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    reply(409, { error: "view_switch_needs_confirm", running: "answer" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(sessionStorage.getItem(key)).not.toBeNull();
    act(() => result.current.dismissConfirm?.()); // "No"
    expect(sessionStorage.getItem(key)).not.toBeNull();
    reply(409, { error: "terminal_still_running" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(sessionStorage.getItem(key)).not.toBeNull();
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(sessionStorage.getItem(key)).not.toBeNull();
    reply(200, { task: { ...base, view: "terminal" } });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  // @covers FR-01.86
  it("item 9: a question for one direction disappears when the view flips meanwhile, and nothing is sent", async () => {
    chatSetting();
    const { result, rerender } = renderHook(({ t }) => useTaskView(t), { wrapper, initialProps: { t: base } });
    reply(409, { error: "view_switch_needs_confirm", running: "answer" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(result.current.confirmFor).toEqual({ to: "terminal", running: "answer" });
    const calls = fetchMock.mock.calls.length;
    rerender({ t: { ...base, view: "terminal" } }); // another tab switched this task to the terminal
    expect(result.current.confirmFor).toBeNull();
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  // @covers FR-01.86
  it("item 9: a question and a problem belong to their task and are not shown on another", async () => {
    chatSetting();
    const { result, rerender } = renderHook(({ t }) => useTaskView(t), { wrapper, initialProps: { t: base } });
    reply(409, { error: "view_switch_needs_confirm", running: "answer" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    reply(409, { error: "terminal_still_running" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(result.current.viewProblem).not.toBeNull();
    rerender({ t: { ...base, taskId: "t2" } });
    expect(result.current.confirmFor).toBeNull();
    expect(result.current.viewProblem).toBeNull();
  });

  // @covers FR-01.86
  it("item 9: a confirmation without a known running kind is kept as null, never guessed as an answer", async () => {
    chatSetting();
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    reply(409, { error: "view_switch_needs_confirm" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(result.current.confirmFor).toEqual({ to: "terminal", running: null });
    reply(409, { error: "view_switch_needs_confirm", running: "something-new" });
    await act(async () => { await result.current.switchView?.("terminal"); });
    expect(result.current.confirmFor).toEqual({ to: "terminal", running: null });
  });

  // @covers FR-01.86
  it("item 12: a task closed when the page loads offers no switch; one that closes after load keeps the row", () => {
    chatSetting();
    const closed = renderHook(() => useTaskView({ ...base, state: "done" } as ExternalTask), { wrapper });
    expect(closed.result.current.canSwitch).toBe(false);
    const later = renderHook(({ t }) => useTaskView(t), { wrapper, initialProps: { t: base } });
    later.rerender({ t: { ...base, state: "done" } as ExternalTask });
    expect(later.result.current.canSwitch).toBe(true);
  });

  // @covers FR-01.86
  it("a view_switched close of this task's terminal socket re-reads the task; another task's does not", () => {
    chatSetting();
    renderHook(() => useTaskView(base), { wrapper });
    const spy = vi.spyOn(qc, "invalidateQueries");
    window.dispatchEvent(new CustomEvent("shipwright:task-view-switched", { detail: { taskId: "other" } }));
    expect(spy).not.toHaveBeenCalled();
    window.dispatchEvent(new CustomEvent("shipwright:task-view-switched", { detail: { taskId: "t1" } }));
    expect(spy).toHaveBeenCalledWith({ queryKey: detailKey("t1") });
  });
});

describe("a terminal refused for a chat reason drops a frozen terminal setting (R-16c)", () => {
  // @covers FR-01.86
  it("a tab frozen as terminal follows a setting that is chat now; one whose setting did not change keeps its freeze", async () => {
    settings({ data: { taskView: "terminal" }, isError: false, refetch: async () => ({ data: { taskView: "chat" } }) });
    const { result } = renderHook(() => useTaskView(base), { wrapper });
    expect(result.current.view).toBe("terminal");
    // the server refuses a shell for this task: the setting is chat now
    settings({ data: { taskView: "chat" }, isError: false, refetch: async () => ({ data: { taskView: "chat" } }) });
    await act(async () => { window.dispatchEvent(new CustomEvent("shipwright:task-view-switched", { detail: { taskId: "t1", refused: true } })); });
    await waitFor(() => expect(result.current.view).toBe("chat"));

    settings({ data: { taskView: "terminal" }, isError: false, refetch: async () => ({ data: { taskView: "terminal" } }) });
    const same = renderHook(() => useTaskView(base), { wrapper });
    await act(async () => { window.dispatchEvent(new CustomEvent("shipwright:task-view-switched", { detail: { taskId: "t1", refused: true } })); });
    expect(same.result.current.view).toBe("terminal");
  });
});

describe("after a view_switched close the tab re-reads the task", () => {
  // @covers FR-01.86
  it("announces that the task is still a terminal when the stored view says so, and stays silent when it is a chat now", async () => {
    chatSetting();
    const seen: string[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ taskId: string }>).detail.taskId);
    window.addEventListener("shipwright:task-view-still-terminal", on);
    qc.setQueryData(detailKey("t1"), { ...base, view: "terminal" });
    renderHook(() => useTaskView({ ...base, view: "terminal" }), { wrapper });
    await act(async () => { window.dispatchEvent(new CustomEvent("shipwright:task-view-switched", { detail: { taskId: "t1" } })); });
    await waitFor(() => expect(seen).toEqual(["t1"]));
    qc.setQueryData(detailKey("t1"), base);
    await act(async () => { window.dispatchEvent(new CustomEvent("shipwright:task-view-switched", { detail: { taskId: "t1" } })); });
    await new Promise((r) => setTimeout(r, 100));
    window.removeEventListener("shipwright:task-view-still-terminal", on);
    expect(seen).toEqual(["t1"]);
  });
});
