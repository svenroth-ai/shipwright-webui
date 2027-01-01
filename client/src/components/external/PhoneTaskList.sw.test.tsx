/* The phone list says on a second line why a 2.0 change cannot be read (FR-01.38); other rows have no such line. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { PhoneTaskList } from "./PhoneTaskList";

afterEach(cleanup);

const task = (taskId: string, over: Record<string, unknown> = {}): ExternalTask =>
  ({ taskId, projectId: "p1", title: "A button", sessionUuid: "", cwd: "/p", pluginDirs: [], createdAt: "", state: "idle",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 }, readOnly: true, ...over }) as ExternalTask;

describe("the phone list", () => {
  // @covers FR-01.38
  it("shows the reason below the row's facts, only where there is one", () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ data: [] }))) as unknown as typeof fetch;
    const labels = { backlog: "Backlog", in_progress: "In progress", done: "Done" } as never;
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <PhoneTaskList labels={labels} sort={"updated" as never} tasks={[task("sw:p1:a", { swUnavailable: "GitHub cannot be read" }), task("sw:p1:b")]} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("task-list-sw-unread-sw:p1:a").textContent).toBe("Shipwright 2.0 status could not be read: GitHub cannot be read");
    expect(screen.queryByTestId("task-list-sw-unread-sw:p1:b")).toBeNull();
  });
});
