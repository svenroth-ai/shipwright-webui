/*
 * The board shows an assistant's interrupted session (assistant-sessions WU
 * 4A2, brief 4b): an "interrupted" chip after the assistant pill when the
 * session's process is gone before the task was done.
 */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useOrgChart } from "../../hooks/useOrgChart";
import type { ExternalTask } from "../../lib/externalApi";
import { TaskCardAssistantPill } from "./TaskCardAssistantPill";

vi.mock("../../hooks/useOrgChart");
beforeEach(() => vi.mocked(useOrgChart).mockReturnValue({ data: undefined } as never));

const session = { runId: "r1", assistant: "planner", mode: "start" as const, startedAt: "2026-12-01T09:00:00Z", owner: { pid: 1, instance: "i" } };
function task(overrides: Partial<ExternalTask> = {}): ExternalTask {
  return {
    taskId: "task-1",
    sessionUuid: "11111111-1111-1111-1111-111111111111",
    title: "Weekly plan",
    cwd: "/tmp/project",
    pluginDirs: [],
    projectId: "project-001",
    state: "awaiting_external_start",
    createdAt: "2026-12-01T08:00:00Z",
    claimedBy: "planner",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    ...overrides,
  };
}
const CHIP = "task-card-session-interrupted-task-1";

describe("board: an interrupted assistant session", () => {
  // @covers FR-01.10
  it("shows the interrupted chip next to the assistant pill", () => {
    render(<TaskCardAssistantPill task={task({ assistantSession: { ...session, interruptedAt: "2026-12-01T10:00:00Z", interruptReason: "owner_gone" } })} />);
    expect(screen.getByTestId("task-card-assistant-task-1")).toBeTruthy();
    expect(screen.getByTestId(CHIP).textContent).toBe("interrupted");
  });

  // @covers FR-01.10
  it("a running session, a done task, and a task without a session show no chip", () => {
    const { rerender } = render(<TaskCardAssistantPill task={task({ assistantSession: session })} />);
    expect(screen.queryByTestId(CHIP)).toBeNull();
    rerender(<TaskCardAssistantPill task={task({ state: "done", assistantSession: { ...session, interruptedAt: "2026-12-01T10:00:00Z" } })} />);
    expect(screen.queryByTestId(CHIP)).toBeNull();
    rerender(<TaskCardAssistantPill task={task({ claimedBy: undefined })} />);
    expect(screen.queryByTestId(CHIP)).toBeNull();
  });
});
