import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClaudeChatSettingRows, TaskViewSettingRows } from "./TaskViewSettingRows";

let stored: Record<string, unknown>;
const puts: Array<Record<string, unknown>> = [];

beforeEach(() => {
  puts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "PUT") { const b = JSON.parse(String(init.body)); puts.push(b); stored = { ...stored, ...b }; }
    return new Response(JSON.stringify({ data: stored }), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TaskViewSettingRows /><ClaudeChatSettingRows /></QueryClientProvider>);

describe("TaskViewSettingRows (E-17, E-20)", () => {
  // @covers FR-01.86
  it("shows both rows with their help and scope text, and the stored values", async () => {
    stored = { taskView: "chat", chatDefaultMode: "plan" };
    mount();
    await waitFor(() => expect(screen.getByTestId("settings-task-view-chat")).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByText(/Tasks on Codex or owned by an assistant always use the terminal/)).toBeInTheDocument();
    expect(screen.getByTestId("settings-chat-mode-plan")).toHaveAttribute("aria-checked", "true");
    expect(screen.getAllByText("Applies on every device.")).toHaveLength(2);
  });

  // @covers FR-01.86
  it("choosing Chat saves at once; choosing Terminal while Chat is stored asks first and saves only on confirm", async () => {
    stored = { taskView: "terminal" };
    mount();
    await waitFor(() => expect(screen.getByTestId("settings-task-view-terminal")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("settings-task-view-chat"));
    await waitFor(() => expect(puts).toEqual([{ taskView: "chat" }]));
    await waitFor(() => expect(screen.getByTestId("settings-task-view-chat")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("settings-task-view-terminal"));
    expect(screen.getByTestId("settings-task-view-confirm")).toHaveTextContent("Running chats will be ended.");
    expect(puts).toHaveLength(1);
    fireEvent.click(screen.getByTestId("settings-task-view-confirm-yes"));
    await waitFor(() => expect(puts.at(-1)).toEqual({ taskView: "terminal" }));
  });

  // @covers FR-01.86
  it("the start-mode row saves the chosen mode", async () => {
    stored = {};
    mount();
    await waitFor(() => expect(screen.getByTestId("settings-chat-mode-default")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("settings-chat-mode-acceptEdits"));
    await waitFor(() => expect(puts).toEqual([{ chatDefaultMode: "acceptEdits" }]));
  });

  // @covers FR-01.86
  it("the Remote Control toggle shows only while Chat is selected, is off by default, and saves at once", async () => {
    stored = { taskView: "terminal" };
    const first = mount();
    await waitFor(() => expect(screen.getByTestId("settings-task-view-terminal")).toHaveAttribute("aria-checked", "true"));
    expect(screen.queryByTestId("settings-chat-remote")).toBeNull();
    first.unmount();
    stored = { taskView: "chat" };
    mount();
    const toggle = await screen.findByTestId("settings-chat-remote-switch");
    expect(toggle).not.toBeChecked();
    expect(screen.getByText("Remote Control for every chat")).toBeInTheDocument();
    expect(toggle).toHaveClass("sw-switch"); // the same sliding switch the other settings use
    expect(toggle).toHaveAttribute("role", "switch");
    expect(screen.getByText(/reachable from the Claude app/)).toBeInTheDocument();
    const help = screen.getByTestId("settings-chat-remote-help");
    expect(help).toHaveTextContent(/chats that are running now/);
    expect(help).toHaveTextContent(/chats you switched by hand/);
    expect(help).toHaveTextContent(/running with Remote Control on connect again by themselves/);
    expect(help).toHaveTextContent(/about half a minute/);
    expect(help).toHaveTextContent(/answer that was running at the restart does not continue/);
    expect(help).toHaveTextContent(/24 hours start again with each restart/);
    fireEvent.click(toggle);
    await waitFor(() => expect(puts).toEqual([{ chatRemoteControl: true }]));
    await waitFor(() => expect(screen.getByTestId("settings-chat-remote-switch")).toBeChecked());
  });
});

describe("the default model row", () => {
  // @covers FR-01.86
  it("shows the stored model, saves a choice and clears it again", async () => {
    stored = { defaultModel: "sonnet" };
    mount();
    await waitFor(() => expect(screen.getByTestId("settings-default-model-sonnet")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("settings-default-model-opus"));
    await waitFor(() => expect(puts).toEqual([{ defaultModel: "opus" }]));
    await waitFor(() => expect(screen.getByTestId("settings-default-model-opus")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("settings-default-model-claude"));
    await waitFor(() => expect(puts.at(-1)).toEqual({ defaultModel: "" }));
  });

  // @covers FR-01.86
  it("keeps a stored id that is none of the aliases as a segment of its own", async () => {
    stored = { defaultModel: "claude-fable-5-1" };
    mount();
    await waitFor(() => expect(screen.getByTestId("settings-default-model-claude-fable-5-1")).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByTestId("settings-default-model-claude-fable-5-1")).toHaveTextContent("Fable 5.1");
  });
});
