/*
 * MissionInfoPanel.remote.test.tsx — the Remote Control row of the info panel: a chat task gets the switchable row IN PLACE of the
 * read-only pill, every other task keeps the pill exactly as before (FR-01.86, AC 1 and 13; R-1).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TaskViewContext, type TaskViewValue } from "../../../contexts/TaskViewContext";
import type { ExternalTask } from "../../../lib/externalApi";
import { MissionInfoPanel } from "./MissionInfoPanel";

afterEach(() => vi.unstubAllGlobals());
const task = { taskId: "t1", projectId: "unassigned", cwd: "C:\\dev\\app", state: "active" } as unknown as ExternalTask;
const info = { status: "ok", info: { sessionUuid: "u", context: { tokens: 1, model: null, at: null, compactedSince: false, tokensAfterCompaction: null }, compaction: { count: 0, last: null }, outputs: [], remoteControl: { active: true, onceEnabled: true, pid: 1 }, subagents: [], scan: { truncated: false, scannedBytes: 1, sizeBytes: 1, outputsTruncated: 0, subagentsTruncated: 0 } } };
const ctx = (view: TaskViewValue["view"]): TaskViewValue => ({ view, settingChanged: false, showWorkspace: () => undefined, requestReload: () => undefined });

function mount(view: TaskViewValue["view"] | null) {
  const f = vi.fn(async (url: string) => String(url).includes("/remote")
    ? new Response(JSON.stringify({ state: "off", canSwitch: true, mayBeLive: false, on: false, pending: false, own: false }), { status: 200, headers: { "content-type": "application/json" } })
    : new Response(JSON.stringify(info), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", f);
  const panel = <MissionInfoPanel task={task} onOpenOutput={() => undefined} />;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{view === null ? panel : <TaskViewContext.Provider value={ctx(view)}>{panel}</TaskViewContext.Provider>}</QueryClientProvider>);
  return f;
}
const remoteCalls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => String(c[0]).includes("/api/chat/")).length;

describe("Remote Control row of the info panel", () => {
  it("a task shown as a chat gets the switchable row in place of the pill (one row, same container id)", async () => { // @covers FR-01.86
    mount("chat");
    expect(await screen.findByTestId("env-rc-switch")).toBeInTheDocument();
    expect(screen.getAllByTestId("env-remote-control")).toHaveLength(1);
    expect(screen.queryByTestId("env-remote-pill")).toBeNull();
    expect(screen.queryByTestId("env-remote-unknown")).toBeNull();
  });

  it("a terminal task, and a panel outside the task page, keep the read-only pill, without a control and without a chat request", async () => { // @covers FR-01.86
    for (const v of ["terminal", null] as const) {
      const f = mount(v);
      await waitFor(() => expect(screen.getByTestId("env-remote-pill")).toHaveTextContent("On"));
      expect(screen.queryByTestId("env-rc-switch")).toBeNull();
      expect(screen.queryByTestId("env-rc-state")).toBeNull();
      expect(remoteCalls(f)).toBe(0);
      document.body.innerHTML = "";
    }
  });
});

describe("a 2.0 change in the info panel", () => {
  it("names a repair \"Bug fix\" and adds nothing to any other task", async () => { // @covers FR-01.01
    for (const swFix of [true, undefined]) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "missing" }))));
      const view = render(<QueryClientProvider client={new QueryClient()}><MissionInfoPanel task={{ ...task, swFix } as ExternalTask} onOpenOutput={() => undefined} /></QueryClientProvider>);
      if (swFix) expect(screen.getByTestId("env-change-kind")).toHaveTextContent("Bug fix");
      else expect(screen.queryByTestId("env-change-kind")).toBeNull();
      view.unmount();
    }
  });
});
