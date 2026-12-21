/*
 * RemoteControlRow.test.tsx — the five states, the link, the switch (FR-01.86, AC 1 to 6; E-10, R-1, R-6).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RemoteView } from "../../../lib/chatRemoteApi";
import { RemoteControlRow } from "./RemoteControlRow";

afterEach(() => vi.unstubAllGlobals());
const URL_OK = "https://claude.ai/code/session_FIXTURE";
let view: RemoteView;
const posts: unknown[] = [];

function mount(active = true) {
  posts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      view = { state: JSON.parse(String(init.body)).enabled ? "waiting" : "off", url: null, canSwitch: true };
    }
    return new Response(JSON.stringify(view), { status: 200, headers: { "content-type": "application/json" } });
  }));
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RemoteControlRow taskId="t1" active={active} /></QueryClientProvider>);
}
const stateText = () => screen.getByTestId("env-rc-state");

describe("RemoteControlRow states", () => {
  it.each<[RemoteView, string, string]>([
    [{ state: "off", url: null, canSwitch: true }, "Off", "Switch on"],
    [{ state: "waiting", url: null, canSwitch: true }, "Connects with your next message", "Switch off"],
    [{ state: "connecting", url: null, canSwitch: true }, "Connecting", "Switch off"],
    [{ state: "connected", url: URL_OK, canSwitch: true }, "Connected", "Switch off"],
    [{ state: "failed", url: null, detail: "Not signed in with a Claude subscription.", canSwitch: true }, "Failed", "Switch on"],
  ])("%j shows the state and one control", async (v, label, control) => { // @covers FR-01.86
    view = v;
    mount();
    await waitFor(() => expect(stateText()).toHaveTextContent(label));
    expect(screen.getByTestId("env-rc-switch")).toHaveTextContent(control);
    expect(screen.getByTestId("env-remote-control")).toBeInTheDocument(); // the container id of the row it replaces
  });

  it("the link opens claude.ai in a new tab with noopener, only while connected", async () => { // @covers FR-01.86
    view = { state: "connected", url: URL_OK, canSwitch: true };
    mount();
    const link = await screen.findByTestId("env-rc-link");
    expect(link).toHaveAttribute("href", URL_OK);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("no link for connecting, off or waiting, and none for an address that fails the rule", async () => { // @covers FR-01.86
    for (const v of [{ state: "connecting", url: URL_OK }, { state: "off", url: URL_OK }, { state: "waiting", url: URL_OK }, { state: "connected", url: "https://claude.ai.evil.example/x" }] as const) {
      view = { ...v, canSwitch: true };
      const { unmount } = mount();
      await waitFor(() => expect(screen.getByTestId("env-rc-switch")).toBeInTheDocument());
      expect(screen.queryByTestId("env-rc-link")).toBeNull();
      unmount();
    }
  });

  it("a failure says why, in the row's own words, and the chat is not blamed", async () => { // @covers FR-01.86
    view = { state: "failed", url: null, detail: "Remote Control needs a Claude subscription.", canSwitch: true };
    mount();
    expect(await screen.findByTestId("env-rc-problem")).toHaveTextContent("Remote Control needs a Claude subscription.");
    expect(screen.getByTestId("env-rc-problem")).toHaveTextContent("The chat keeps working");
  });

  it("the switch sends the new wish and shows the answer", async () => { // @covers FR-01.86
    view = { state: "off", url: null, canSwitch: true };
    mount();
    fireEvent.click(await screen.findByTestId("env-rc-switch"));
    await waitFor(() => expect(stateText()).toHaveTextContent("Connects with your next message"));
    expect(posts).toEqual([{ enabled: true }]);
    fireEvent.click(screen.getByTestId("env-rc-switch"));
    await waitFor(() => expect(stateText()).toHaveTextContent("Off"));
    expect(posts).toEqual([{ enabled: true }, { enabled: false }]);
  });

  it("a task without a chat (409) says not available and offers no switch", async () => { // @covers FR-01.86
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "task_view_terminal" }), { status: 409, headers: { "content-type": "application/json" } })));
    render(<QueryClientProvider client={new QueryClient()}><RemoteControlRow taskId="t1" active /></QueryClientProvider>);
    await waitFor(() => expect(stateText()).toHaveTextContent("Not available"));
    expect(screen.queryByTestId("env-rc-switch")).toBeNull();
  });

  it("asks nothing while the panel is inactive", async () => { // @covers FR-01.86
    view = { state: "off", url: null, canSwitch: true };
    mount(false);
    await new Promise((r) => setTimeout(r, 30));
    expect(fetch).not.toHaveBeenCalled();
  });
});
