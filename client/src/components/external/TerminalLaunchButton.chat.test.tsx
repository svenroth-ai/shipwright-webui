import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { TerminalLaunchButton } from "./TerminalLaunchButton";

const task = { taskId: "task-a", state: "draft" } as ExternalTask;
const wrap = (variant: "solid" | "primary" = "solid") => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><TerminalLaunchButton task={task} variant={variant} /></QueryClientProvider></MemoryRouter>);

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("TerminalLaunchButton answers of the chat target (FR-01.86)", () => {
  // @covers FR-01.86
  it("a chat refusal is shown in words, not as the raw HTTP body", async () => {
    globalThis.fetch = vi.fn(async () => new Response('{"error":"folder_not_trusted"}', { status: 409 })) as unknown as typeof fetch;
    wrap("primary");
    fireEvent.click(screen.getByTestId("terminal-launch-btn"));
    const shown = await screen.findByTestId("terminal-launch-error");
    expect(shown).toHaveTextContent("trust");
    expect(shown).not.toHaveTextContent("HTTP 409");
  });

  // @covers FR-01.86
  it("a chat answer stores no pending launch for a terminal", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ target: "chat", task: { taskId: "task-a" }, started: true }), { status: 200 })) as unknown as typeof fetch;
    wrap();
    fireEvent.click(screen.getByTestId("terminal-launch-solid-launch"));
    await vi.waitFor(() => expect((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(sessionStorage.getItem("webui:pending-auto-launch:task-a")).toBeNull();
  });

  // @covers FR-01.86
  it("a terminal answer stores the commands for the task page", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ target: "terminal", task: { taskId: "task-a" }, commands: { powershell: "a", cmd: "b", posix: "c" } }), { status: 200 })) as unknown as typeof fetch;
    wrap();
    fireEvent.click(screen.getByTestId("terminal-launch-solid-launch"));
    await vi.waitFor(() => expect(sessionStorage.getItem("webui:pending-auto-launch:task-a")).not.toBeNull());
  });
});
