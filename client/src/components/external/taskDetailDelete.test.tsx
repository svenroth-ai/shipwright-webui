/*
 * Delete from the task header (FR-01.38): the phone sheet asks in every state;
 * the dropdown (desktop and landscape tablet) keeps asking only where a CLI may
 * be attached.
 *
 * @covers FR-01.38
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import type { ExternalTask, ExternalTaskState } from "../../lib/externalApi";

const layout = vi.hoisted(() => ({ phone: true }));
vi.mock("../../hooks/useTaskDetailLayout", () => ({
  useTaskDetailLayout: () => ({ phone: layout.phone, tablet: !layout.phone }),
}));
vi.mock("../../hooks/useMissionState", () => ({ useMissionState: () => "done" }));

import { MissionTopRow } from "./mission/MissionTopRow";

const DELETES_AT_ONCE: ExternalTaskState[] = ["done", "draft", "launch_failed", "jsonl_missing"];
const ASKS: ExternalTaskState[] = ["active", "idle", "awaiting_external_start"];

const deletes: string[] = [];

async function pressDelete(state: ExternalTaskState) {
  const task: ExternalTask = {
    taskId: "t-del",
    sessionUuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    cwd: "C:/tmp/demo",
    pluginDirs: [],
    title: "Delete me",
    projectId: "p",
    state,
    createdAt: "2026-04-20",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <MissionTopRow task={task} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await user.click(screen.getByTestId("task-detail-menu-trigger"));
  await user.click(await screen.findByTestId("task-detail-menu-delete"));
  return user;
}

beforeEach(() => {
  deletes.length = 0;
  globalThis.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "DELETE") deletes.push(String(url));
    return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
});

// @covers FR-01.38
describe("phone sheet", () => {
  beforeEach(() => {
    layout.phone = true;
  });

  it.each([...DELETES_AT_ONCE, ...ASKS])("%s: asks first, and Cancel deletes nothing", async (state) => {
    const user = await pressDelete(state);
    await user.click(await screen.findByTestId("confirm-delete-cancel"));
    expect(screen.queryByTestId("confirm-delete-dialog")).toBeNull();
    expect(deletes).toEqual([]);
  });

  it("confirming deletes the task", async () => {
    const user = await pressDelete("draft");
    await user.click(await screen.findByTestId("confirm-delete-confirm"));
    await waitFor(() => expect(deletes).toHaveLength(1));
  });
});

// @covers FR-01.38
describe("dropdown", () => {
  beforeEach(() => {
    layout.phone = false;
  });

  it.each(DELETES_AT_ONCE)("%s: deletes at once, as before", async (state) => {
    await pressDelete(state);
    await waitFor(() => expect(deletes).toHaveLength(1));
    expect(screen.queryByTestId("confirm-delete-dialog")).toBeNull();
  });

  it.each(ASKS)("%s: asks first, as before", async (state) => {
    await pressDelete(state);
    expect(await screen.findByTestId("confirm-delete-dialog")).toBeInTheDocument();
    expect(deletes).toEqual([]);
  });
});
