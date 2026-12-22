/*
 * RemoteControlRow.test.tsx — the sliding switch, its states and the one quiet line (FR-01.86, E-10, R-1, R-4, R-15).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RemoteView } from "../../../lib/chatRemoteApi";
import { RemoteControlRow } from "./RemoteControlRow";

afterEach(() => vi.unstubAllGlobals());
let view: RemoteView;
let hold: Promise<void> | null = null;
const posts: unknown[] = [];
const V = (over: Partial<RemoteView> & Pick<RemoteView, "state">): RemoteView => ({ canSwitch: true, mayBeLive: false, on: false, pending: false, own: false, canConnect: false, ...over });

function mount(active = true) {
  posts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      if (hold) await hold;
      const b = JSON.parse(String(init.body)) as { enabled?: boolean; connect?: true };
      if (b.connect !== true) view = V({ state: b.enabled ? "waiting" : "off", on: b.enabled === true, own: true }); // "Connect now" stores no choice of the chat's own
    }
    return new Response(JSON.stringify(view), { status: 200, headers: { "content-type": "application/json" } });
  }));
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RemoteControlRow taskId="t1" active={active} /></QueryClientProvider>);
}
const sw = () => screen.getByTestId("env-rc-switch") as HTMLInputElement;

// @covers FR-01.86
describe("RemoteControlRow: one sliding switch", () => {
  it.each<[RemoteView, boolean, string | null]>([
    [V({ state: "off" }), false, null],
    [V({ state: "waiting", on: true }), true, "Connects with your next message"],
    [V({ state: "connecting", on: true, pending: true }), true, null],
    [V({ state: "connected", on: true }), true, null],
  ])("%j: switch %s, line %s", async (v, checked, line) => {
    view = v;
    mount();
    await waitFor(() => expect(screen.getByTestId("env-rc-switch")).toBeInTheDocument());
    expect(sw().checked).toBe(checked);
    expect(sw()).toHaveClass("sw-switch"); // the app's existing switch, not a second one
    expect(sw()).toHaveAttribute("role", "switch");
    expect(screen.getByLabelText("Remote Control")).toBe(sw());
    expect(screen.getByTestId("env-remote-control")).toBeInTheDocument(); // the container id of the row it replaces
    expect(screen.getByTestId("env-rc-state")).toHaveAttribute("data-state", v.state);
    if (line === null) expect(screen.queryByTestId("env-rc-note")).toBeNull(); else expect(screen.getByTestId("env-rc-note")).toHaveTextContent(line);
    expect(screen.queryByTestId("env-rc-link")).toBeNull();
  });

  it("an unconfirmed request disables the switch, shows the target position and marks it busy", async () => { // @covers FR-01.86
    view = V({ state: "connecting", on: true, pending: true });
    mount();
    await waitFor(() => expect(sw()).toBeDisabled());
    expect(sw()).toHaveAttribute("aria-busy", "true");
    expect(sw().checked).toBe(true);
    view = V({ state: "off", on: false, pending: true }); // a switch-off written and not yet confirmed
    const { unmount } = mount();
    unmount();
    mount();
    await waitFor(() => expect(screen.getAllByTestId("env-rc-switch").some((s) => !(s as HTMLInputElement).checked && (s as HTMLInputElement).disabled)).toBe(true));
  });

  it("a failure says why in one line and the chat is not blamed", async () => { // @covers FR-01.86
    view = V({ state: "failed", detail: "Remote Control needs a Claude subscription." });
    mount();
    expect(await screen.findByTestId("env-rc-problem")).toHaveTextContent("Remote Control needs a Claude subscription.");
    expect(screen.getByTestId("env-rc-problem")).toHaveTextContent("The chat keeps working");
    expect(sw().checked).toBe(false);
  });

  it("a failure that may still be on keeps the switch on, says so, and the switch writes enabled:false (C-1)", async () => { // @covers FR-01.86
    view = V({ state: "failed", detail: "Cannot disconnect now.", mayBeLive: true, on: true });
    mount();
    expect(await screen.findByTestId("env-rc-problem")).toHaveTextContent("May still be on. Switch it off again.");
    expect(screen.getByTestId("env-rc-problem")).not.toHaveTextContent("did not start");
    expect(sw().checked).toBe(true);
    fireEvent.click(sw());
    await waitFor(() => expect(posts).toEqual([{ enabled: false }]));
  });

  it("moving the switch sends the wish, shows the target at once and the answer after", async () => { // @covers FR-01.86
    view = V({ state: "off" });
    let release: () => void = () => undefined;
    hold = new Promise<void>((r) => { release = r; });
    mount();
    fireEvent.click(await screen.findByTestId("env-rc-switch"));
    await waitFor(() => expect(sw().checked).toBe(true)); // the target, while the request is open
    expect(sw()).toBeDisabled();
    expect(sw()).toHaveAttribute("aria-busy", "true");
    release();
    hold = null;
    await waitFor(() => expect(sw()).not.toBeDisabled());
    expect(sw().checked).toBe(true);
    expect(screen.getByTestId("env-rc-note")).toHaveTextContent("Connects with your next message");
    expect(posts).toEqual([{ enabled: true }]);
    fireEvent.click(sw());
    await waitFor(() => expect(sw().checked).toBe(false));
    expect(posts).toEqual([{ enabled: true }, { enabled: false }]);
  });

  it("a request that could not be sent says so", async () => { // @covers FR-01.86
    view = V({ state: "off" });
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => init?.method === "POST" ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(view), { status: 200, headers: { "content-type": "application/json" } })));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RemoteControlRow taskId="t1" active /></QueryClientProvider>);
    fireEvent.click(await screen.findByTestId("env-rc-switch"));
    expect(await screen.findByTestId("env-rc-problem")).toHaveTextContent("could not be sent");
  });

  it("a task without a chat (409) says not available and offers no switch", async () => { // @covers FR-01.86
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "task_view_terminal" }), { status: 409, headers: { "content-type": "application/json" } })));
    render(<QueryClientProvider client={new QueryClient()}><RemoteControlRow taskId="t1" active /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId("env-rc-problem")).toHaveTextContent("Not available"));
    expect(screen.queryByTestId("env-rc-switch")).toBeNull();
  });

  it("an address in the answer is never shown or linked", async () => { // @covers FR-01.86
    view = { ...V({ state: "connected", on: true }), url: "https://claude.ai/code/session_FIXTURE" } as RemoteView;
    mount();
    await screen.findByTestId("env-rc-switch");
    expect(document.body.innerHTML).not.toContain("session_FIXTURE");
    expect(document.querySelector("a")).toBeNull();
  });

  it("asks nothing while the panel is inactive", async () => { // @covers FR-01.86
    view = V({ state: "off" });
    mount(false);
    await new Promise((r) => setTimeout(r, 30));
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("RemoteControlRow: Connect now (unit 3a, R-1)", () => {
  // @covers FR-01.86
  it("a wanted chat with a conversation and no process offers Connect now inside the quiet line; a click asks the server to connect, not to switch on", async () => {
    view = V({ state: "waiting", on: true, canConnect: true });
    mount();
    const btn = await screen.findByTestId("env-rc-connect");
    expect(screen.getByTestId("env-rc-note")).toHaveTextContent("Connects with your next message");
    expect(screen.getByTestId("env-rc-note")).toContainElement(btn);
    expect(btn).toHaveTextContent("Connect now");
    expect(btn.tagName).toBe("BUTTON");
    expect(btn.className).not.toMatch(/text-info|blue/);
    expect(screen.queryByTestId("env-rc-link")).toBeNull();
    expect(document.querySelector("a[href*='claude.ai']")).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(posts).toEqual([{ connect: true }])); // the chat's own choice is not stored by this click
  });

  // @covers FR-01.86
  it.each<[string, RemoteView]>([
    ["no earlier conversation", V({ state: "waiting", on: true, canConnect: false })],
    ["already connecting", V({ state: "connecting", on: true, pending: true, canConnect: true })],
    ["switched off", V({ state: "off", canConnect: true })],
  ])("no Connect now: %s", async (_label, v) => {
    view = v;
    mount();
    await waitFor(() => expect(screen.getByTestId("env-rc-switch")).toBeInTheDocument());
    expect(screen.queryByTestId("env-rc-connect")).toBeNull();
  });
});
