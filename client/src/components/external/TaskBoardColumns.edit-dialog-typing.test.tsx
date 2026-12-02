/*
 * Edit Task dialog typed inside the board's draggable card.
 * iterate-2026-12-02-board-task-state-search-triage-perf (checkpoint 1, bug).
 *
 * EditTaskModal is rendered by TaskCard, which DraggableCard wraps in dnd-kit's
 * useDraggable listeners. The dialog is portalled out of the DOM, but React
 * synthetic events still bubble through the React tree — so Space/Enter typed
 * into the dialog reached dnd-kit's KeyboardSensor on the wrapper, which
 * preventDefault()s them (its `event.target !== activatorNode` guard is inert
 * because the wrapper sets no activator node). Result: no space, no newline.
 *
 * This runs against the real board (real DraggableCard) — the bug is only
 * reproducible there, never in a standalone EditTaskModal render.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi } from "vitest";

import { TaskBoardColumns } from "./TaskBoardColumns";
import type { ExternalTask } from "../../lib/externalApi";

vi.mock("../../hooks/useProjectActions", () => ({
  useProjectActions: () => ({
    data: {
      actions: [
        {
          id: "new-task",
          label: "New task",
          kind: "external_launch",
          modal_fields: ["title", "description", "tags"],
        },
      ],
      phases: [],
      defaults: { autonomy: "guided" },
      preview: { enabled: false, command: null, port: null, ready_path: null, ready_timeout_seconds: null },
      diagnostics: [],
    },
    isLoading: false,
  }),
}));

function task(): ExternalTask {
  return {
    taskId: "t1",
    sessionUuid: "11111111-1111-1111-1111-111111111111",
    title: "T",
    cwd: "/tmp/p",
    pluginDirs: [],
    projectId: "p",
    actionId: "new-task",
    state: "draft",
    createdAt: "2026-12-02T00:00:00Z",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
  };
}

async function openEditDialog() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TaskBoardColumns tasks={[task()]} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByTestId("task-card-menu-t1"));
  await user.click(await screen.findByTestId("task-card-edit-t1"));
  await screen.findByTestId("edit-task-modal");
  return user;
}

describe("Edit Task dialog inside a draggable board card", () => {
  // @covers FR-01.01
  it("accepts Space in the title and Space + Enter in the description", async () => {
    const user = await openEditDialog();

    const title = screen.getByTestId("edit-task-title-input") as HTMLInputElement;
    await user.clear(title);
    await user.type(title, "hello big world");
    expect(title.value).toBe("hello big world");

    const desc = screen.getByTestId("edit-task-description-input") as HTMLTextAreaElement;
    await user.type(desc, "line one{Enter}line two");
    expect(desc.value).toBe("line one\nline two");
  });

  // @covers FR-01.01
  it("does not start a drag (no dnd announcer lift) from a key typed in the dialog", async () => {
    const user = await openEditDialog();
    const desc = screen.getByTestId("edit-task-description-input") as HTMLTextAreaElement;
    await user.click(desc);
    await user.keyboard(" ");
    expect(desc.value).toBe(" ");
  });
});
