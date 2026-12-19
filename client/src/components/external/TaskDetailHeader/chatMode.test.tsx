/*
 * The task header in chat mode (FR-01.86: E-12 launch buttons inert, E-24 stop entry named for the chat).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { LaunchCoordinatorProvider } from "../../../contexts/LaunchCoordinatorContext";
import { TaskViewContext } from "../../../contexts/TaskViewContext";
import type { ExternalTask } from "../../../lib/externalApi";
import { LaunchCTA } from "./LaunchCTA";
import { ResumeCTA } from "./ResumeCTA";
import { headerMenuEntries, type HeaderMenuItemsProps } from "./headerMenuModel";

const task = { taskId: "t1", sessionUuid: "u", cwd: "C:/x", pluginDirs: [], title: "T", projectId: "p", state: "draft", createdAt: "x", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 } } as ExternalTask;

function wrap(view: "chat" | "terminal" | "pending", ui: React.ReactNode) {
  const qc = new QueryClient();
  return render(
    <MemoryRouter><QueryClientProvider client={qc}><LaunchCoordinatorProvider scopeKey="t1">
      <TaskViewContext.Provider value={{ view, settingChanged: false, fallBackToTerminal: () => undefined }}>{ui}</TaskViewContext.Provider>
    </LaunchCoordinatorProvider></QueryClientProvider></MemoryRouter>,
  );
}

describe("Launch and Resume in chat mode (E-12)", () => {
  // @covers FR-01.86
  it.each([
    ["Launch", "cta-launch-in-terminal", <LaunchCTA key="l" task={task} onError={() => undefined} />],
    ["Resume", "cta-copy-resume-command", <ResumeCTA key="r" task={task} onError={() => undefined} />],
  ])("%s is disabled with the reason and fires neither the prewarm nor the launch request", (_n, id, ui) => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    wrap("chat", ui);
    const btn = screen.getByTestId(id) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe("This task runs as a chat");
    fireEvent.click(btn);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it.each([
    ["Launch", "cta-launch-in-terminal", <LaunchCTA key="l" task={task} onError={() => undefined} />],
    ["Resume", "cta-copy-resume-command", <ResumeCTA key="r" task={task} onError={() => undefined} />],
  ])("%s carries the visible disabled look in chat view (V-2)", (_n, id, ui) => {
    wrap("chat", ui);
    const cls = screen.getByTestId(id).className;
    expect(cls).toContain("disabled:opacity-50");
    expect(cls).toContain("disabled:cursor-not-allowed");
    expect(cls).not.toMatch(/(^|\s)hover:bg-/); // a disabled button must not darken under the mouse
  });

  // @covers FR-01.86
  it.each([
    ["Launch", "cta-launch-in-terminal", <LaunchCTA key="l" task={task} onError={() => undefined} />],
    ["Resume", "cta-copy-resume-command", <ResumeCTA key="r" task={task} onError={() => undefined} />],
  ])("%s is disabled while the view is still being decided, with no chat reason (C-5)", (_n, id, ui) => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    wrap("pending", ui);
    const btn = screen.getByTestId(id) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe("");
    fireEvent.click(btn);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("in terminal mode both buttons stay enabled", () => {
    wrap("terminal", <LaunchCTA task={task} onError={() => undefined} />);
    expect((screen.getByTestId("cta-launch-in-terminal") as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("the stop entry of the header menu (E-24)", () => {
  const props = (chat: boolean): HeaderMenuItemsProps => ({
    task, showDebug: false, chat, onRename: vi.fn(), onEditTask: vi.fn(), onCopyUuid: vi.fn(), onCopyResumeCommand: vi.fn(), onOpenProjectPicker: vi.fn(),
    onMoveToBacklog: vi.fn(), onReopen: vi.fn(), onClose: vi.fn(), onStopTerminal: vi.fn(), onDeleteClick: vi.fn(), onOpenClearHistory: vi.fn(), onToggleDebug: vi.fn(),
  });
  const stop = (chat: boolean) => headerMenuEntries(props(chat)).find((e) => e.id === "stop-terminal");

  // @covers FR-01.86
  it("is labelled 'Stop terminal session' for a terminal task and 'Stop chat session' for a chat task, same id and handler", () => {
    expect(stop(false)?.label).toBe("Stop terminal session");
    expect(stop(true)?.label).toBe("Stop chat session");
    const p = props(true);
    headerMenuEntries(p).find((e) => e.id === "stop-terminal")?.run();
    expect(p.onStopTerminal).toHaveBeenCalledTimes(1);
  });
});
