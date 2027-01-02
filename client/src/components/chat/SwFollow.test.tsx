/*
 * The page of a 2.0 change keeps up with its run (FR-01.86): Stop answers at once, what is shown of the change is
 * read again at once and every second, and a waiting message says whether a run will take it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type React from "react";

import { useExternalTask } from "../../hooks/useExternalTasks";
import { getTask } from "../../lib/externalApi";
import { fetchSwChatFrame } from "../../lib/swChatApi";
import { SwResumeCTA } from "../external/TaskDetailHeader/SwResumeCTA";
import { meta, resetPane, sent, sock, state, setSock, up } from "./chatPaneWaiting.harness";
import { ChatPane } from "./ChatPane";
import { SwWaitingContext } from "./swChat";

vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));
vi.mock("./useOlderPages", () => ({ useOlderPages: () => ({ pages: [], status: "idle", before: null, load: () => undefined, beforeCommit: { current: null } }) }));
vi.mock("../../lib/externalApi", async (orig) => ({ ...(await orig<typeof import("../../lib/externalApi")>()), getTask: vi.fn() }));
vi.mock("../../lib/swChatApi", async (orig) => ({ ...(await orig<typeof import("../../lib/swChatApi")>()), fetchSwChatFrame: vi.fn() }));
vi.mock("./SwChatPane", () => ({ SwChatPane: ({ live }: { live: (work: null) => React.ReactNode }) => (
  <SwWaitingContext.Provider value={waiting}>{live(null)}</SwWaitingContext.Provider>
) }));
const waiting = vi.hoisted(() => ({ stopped: undefined as boolean | undefined, idle: undefined as boolean | undefined }));

beforeEach(() => {
  resetPane();
  vi.mocked(getTask).mockReset().mockResolvedValue({ taskId: "sw:p:one" } as never);
  vi.mocked(fetchSwChatFrame).mockReset();
});
afterEach(() => { waiting.stopped = undefined; waiting.idle = undefined; vi.useRealTimers(); vi.unstubAllGlobals(); });

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function Page({ id = "sw:p:one" }: { id?: string }) {
  useExternalTask(id);
  return <ChatPane taskId={id} taskState="active" active onUnsupported={() => undefined} />;
}
const page = (queries = client()) => {
  const el = () => <QueryClientProvider client={queries}><Page /></QueryClientProvider>;
  const view = render(el());
  return { ...view, again: () => view.rerender(el()) };
};
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("Stop in the chat of a 2.0 change", () => {
  // @covers FR-01.86
  it("says at once that it is stopping, takes no second press, and reads the change at once and every second", async () => {
    vi.useFakeTimers();
    up([], meta("running"));
    page();
    await tick(0);
    const before = vi.mocked(getTask).mock.calls.length;
    const stop = screen.getByTestId("chat-stop");
    fireEvent.click(stop);
    expect(stop).toBeDisabled();
    expect(stop).toHaveAttribute("aria-label", "Stopping");
    expect(stop).toHaveAttribute("aria-busy", "true");
    fireEvent.click(stop);
    expect(sent.filter((f) => f.type === "stop")).toHaveLength(1);
    await tick(0);
    expect(getTask).toHaveBeenCalledTimes(before + 1);
    await tick(3_000);
    expect(getTask).toHaveBeenCalledTimes(before + 4);
  });

  // @covers FR-01.86
  it("offers Stop again once the step has ended, or when the chat says why nothing was stopped", async () => {
    up([], meta("running"));
    const view = page();
    fireEvent.click(screen.getByTestId("chat-stop"));
    setSock({ state: state([], meta("running"), { lastError: { code: "sw_refused", message: "No run is working.", nonce: 1 } }) });
    view.again();
    expect(await screen.findByTestId("chat-stop")).toBeEnabled();
    fireEvent.click(screen.getByTestId("chat-stop"));
    expect(screen.getByTestId("chat-stop")).toBeDisabled();
    up([], meta("idle"));
    view.again();
    up([], meta("running"));
    view.again();
    expect(screen.getByTestId("chat-stop")).toBeEnabled();
  });
});

describe("a Stop whose answer is lost", () => {
  // @covers FR-01.86
  it("is offered again once the chat has reconnected", () => {
    up([], meta("running"));
    const view = page();
    fireEvent.click(screen.getByTestId("chat-stop"));
    setSock({ connection: "disconnected", state: state([], meta("running"), { ready: false }) });
    view.again();
    expect(screen.getByTestId("chat-stop")).toBeDisabled();
    up([], meta("running"));
    view.again();
    expect(screen.getByTestId("chat-stop")).toBeEnabled();
  });

  // @covers FR-01.86
  it("is offered again once a read newly shows no run active", () => {
    up([], meta("running"));
    const view = page();
    fireEvent.click(screen.getByTestId("chat-stop"));
    waiting.idle = true;
    up([], meta("running"));
    view.again();
    expect(screen.getByTestId("chat-stop")).toBeEnabled();
  });
});

describe("a stop that waits", () => {
  // @covers FR-01.86
  it("keeps the page reading every second, and every ten once it is over", async () => {
    vi.useFakeTimers();
    vi.mocked(getTask).mockResolvedValue({ taskId: "sw:p:one", swStopping: true } as never);
    up([], meta("idle"));
    page();
    await tick(0);
    await tick(2_000);
    expect(getTask).toHaveBeenCalledTimes(3);
    vi.mocked(getTask).mockResolvedValue({ taskId: "sw:p:one" } as never);
    await tick(1_000);
    await tick(9_000);
    expect(getTask).toHaveBeenCalledTimes(4);
  });
});

describe("Resume on the page of a 2.0 change", () => {
  // @covers FR-01.86
  it("reads the change at once and then every second", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    function Header() {
      useExternalTask("sw:p:one");
      return <SwResumeCTA task={{ taskId: "sw:p:one", projectId: "p" } as never} onError={() => undefined} className="" />;
    }
    render(<QueryClientProvider client={client()}><Header /></QueryClientProvider>);
    await tick(0);
    fireEvent.click(screen.getByTestId("cta-sw-resume"));
    await tick(0);
    const read = vi.mocked(getTask).mock.calls.length;
    expect(read).toBeGreaterThan(1);
    await tick(3_000);
    expect(getTask).toHaveBeenCalledTimes(read + 3);
  });
});

describe("a waiting message", () => {
  const queued = [{ kind: "user" as const, id: "sw-message-b", text: "still waiting", ts: 2, queued: true }];

  // @covers FR-01.86
  it("says that it is handed over when the change continues, once no run will take it", () => {
    up(queued);
    const view = page();
    expect(screen.getByTestId("chat-queued")).toHaveTextContent("Waiting for the next step");
    waiting.stopped = true;
    up(queued);
    view.again();
    expect(screen.getByTestId("chat-queued")).toHaveTextContent("Stopped. Handed over when the change continues");
  });
});
