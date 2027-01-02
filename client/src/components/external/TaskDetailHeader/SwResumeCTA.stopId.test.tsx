import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contextKey } from "../../../hooks/useMissionContext";
import { useOpenSwChat } from "../../../hooks/useSwChatOpened";
import { swChatKey } from "../../../lib/swChatApi";
import { ResumeCTA } from "./ResumeCTA";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const STOP = "a".repeat(32);
const NEWER = "b".repeat(32);
const ID = "sw:p1:a-button";
const feed = { record: { swStopId: STOP } };
const frame = { items: [{ kind: "notice" }], entries: [{ action: { type: "resume", question: "Held", stopId: STOP } }] };
const body = JSON.stringify({ stopId: STOP });

/** What SwChatPlace does on "Open as chat". */
function OpenAsChat() {
  const [, open] = useOpenSwChat(ID);
  return <button type="button" onClick={open}>Open as chat</button>;
}

describe("the stop identifier of Resume on a 2.0 task page", () => {
  // @covers FR-01.04
  it.each([
    ["names a newer stop than the Mission feed", { record: { swStopId: STOP } }],
    ["names a stop the Mission feed has none of yet", { record: {} }],
  ])("sends the chat's stop after \"Open as chat\" in terminal view, where the chat frame %s", async (_name, mission) => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = new QueryClient();
    client.setQueryData(["settings"], { taskView: "terminal" });
    client.setQueryData(contextKey(ID), mission);
    client.setQueryData(swChatKey(ID), { ...frame, entries: [{ action: { type: "resume", question: "Held", stopId: NEWER } }] });
    const task = { taskId: ID, projectId: "p1", readOnly: true } as never;
    render(
      <QueryClientProvider client={client}>
        <OpenAsChat />
        <ResumeCTA task={task} onError={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open as chat" }));
    await waitFor(() => expect(client.getQueryData(["sw-chat-opened", ID])).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]![1]?.body).toBe(JSON.stringify({ stopId: NEWER }));
  });

  // @covers FR-01.04
  it.each([
    ["the one of the Mission feed that shows the words", "terminal", [contextKey(ID), feed], body],
    ["the one of the chat frame that shows the words", "chat", [swChatKey(ID), frame], body],
    ["none, and no body, where the words on screen name none", "terminal", [contextKey(ID), { record: {} }], undefined],
  ])("sends %s", async (_name, taskView, [key, data], sent) => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = new QueryClient();
    client.setQueryData(["settings"], { taskView });
    client.setQueryData(key as readonly unknown[], data);
    // The task query polls on its own: what it names may be newer than the words on screen.
    const task = { taskId: ID, projectId: "p1", readOnly: true, swStopId: NEWER } as never;
    render(
      <QueryClientProvider client={client}>
        <ResumeCTA task={task} onError={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]![1]?.body).toBe(sent);
  });
});
