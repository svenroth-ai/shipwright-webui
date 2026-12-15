/*
 * A board card is a stretched-link card (FR-01.38): the title link carries data-nav-item for j/k, so the
 * compact-density hook must sit on the CARD (data-density-row), and the launch-failure notice must be lifted above
 * the link (task-card-raised) so its path stays selectable and scrollable.
 */
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { TaskCard } from "./TaskCard";
import type { ExternalTask } from "../../lib/externalApi";

vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => vi.fn(),
}));

const here = path.dirname(fileURLToPath(import.meta.url));

function makeTask(o: Partial<ExternalTask> = {}): ExternalTask {
  return {
    taskId: "t-d1",
    sessionUuid: "12345678-1234-4234-8234-123456789abc",
    cwd: "/home/me/proj",
    pluginDirs: [],
    title: "A task",
    projectId: "p1",
    state: "jsonl_missing",
    createdAt: "2026-07-10",
    firstJsonlObservedAt: undefined,
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    ...o,
  };
}

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

// @covers FR-01.38
describe("TaskCard — density hook and the launch-failure notice sit with the card, not the link", () => {
  it("puts data-density-row on the card and keeps data-nav-item on the title link only", () => {
    wrap(<TaskCard task={makeTask()} />);
    const card = screen.getByTestId("task-card-t-d1");
    const link = screen.getByTestId("task-card-link-t-d1");
    expect(card).toHaveAttribute("data-density-row");
    expect(card).not.toHaveAttribute("data-nav-item");
    expect(link).toHaveAttribute("data-nav-item");
    expect(link).not.toHaveAttribute("data-density-row");
  });

  it("lifts the jsonl_missing notice above the stretched link (task-card-raised)", () => {
    wrap(<TaskCard task={makeTask()} />);
    const notice = screen.getByTestId("task-card-failure-t-d1");
    expect(notice.closest(".task-card-raised")).not.toBeNull();
  });

  it("marks the List row and the project card as density rows in source", () => {
    for (const [file, hook] of [
      ["TaskList.tsx", "data-density-row"],
      ["ProjectLogCard.tsx", "data-density-row"],
    ]) {
      expect(fs.readFileSync(path.join(here, file), "utf8"), file).toContain(hook);
    }
  });
});
