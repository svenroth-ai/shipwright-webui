/* Shipwright 2.0 entries reuse the card, the rows and the campaign card, without actions. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TaskCard } from "./TaskCard";
import { TaskList } from "./TaskList";
import { PhoneTaskList } from "./PhoneTaskList";
import { CampaignLaneCard } from "./CampaignLaneCard";
import { useWithSwCards } from "../../hooks/useSwCards";
import type { ExternalTask } from "../../lib/externalApi";
import type { Campaign } from "../../lib/campaignsApi";
import type { Project } from "../../types";
import * as swBoard from "../../lib/swBoard";
import { queryKeys } from "../../lib/queryKeys";
import * as api from "../../lib/api";

const ID = "sw:p1:matrix-names-the-test-file";
const card = {
  taskId: ID,
  sessionUuid: "",
  title: "matrix-names-the-test-file",
  cwd: "/p",
  pluginDirs: [],
  projectId: "p1",
  state: "active",
  createdAt: "",
  inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
  readOnly: true,
  readOnlyNote: "Commit the implementation",
} as ExternalTask;

/** A card that stands for the project as a whole has no task page. */
const notice = { ...card, taskId: "sw:p1::status" } as ExternalTask;

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("read-only change card", () => {
  // @covers FR-01.01
  it("offers no task page, menu or button and reads no phase from its name", () => {
    wrap(<TaskCard task={notice} />);
    const root = screen.getByTestId(`task-card-${notice.taskId}`);
    expect(root.querySelector("a")).toBeNull();
    expect(root.querySelector("button")).toBeNull();
    expect(screen.queryByTestId(`task-card-phase-${notice.taskId}`)).toBeNull();
    expect(root).toHaveAttribute("title", "Commit the implementation");
    expect(root).toHaveTextContent("matrix-names-the-test-file");
  });

  // @covers FR-01.01
  it("is a plain row in the list view", () => {
    wrap(<TaskList tasks={[notice]} />);
    const row = screen.getByTestId(`task-list-row-${notice.taskId}`);
    expect(row.querySelector("a")).toBeNull();
    expect(row.querySelector("button")).toBeNull();
  });

  // @covers FR-01.01
  it("is a plain row on a phone", () => {
    wrap(<PhoneTaskList tasks={[notice]} labels={{ backlog: "Backlog", in_progress: "In Progress", done: "Done" }} sort="updated-desc" />);
    const row = screen.getByTestId(`task-list-row-${notice.taskId}`);
    expect(row.querySelector("button")).toBeNull();
    expect(row).not.toHaveAttribute("data-nav-item");
    expect(row).not.toHaveAttribute("tabindex");
  });
});

describe("card of a 2.0 change", () => {
  // @covers FR-01.66
  it("leads to the task page from the board, the list and the phone list; its one button is the card menu", () => {
    wrap(<TaskCard task={card} />);
    expect(screen.getByTestId(`task-card-link-${ID}`)).toHaveAttribute("href", `/tasks/${ID}`);
    const buttons = screen.getByTestId(`task-card-${ID}`).querySelectorAll("button");
    expect([...buttons].map((b) => b.getAttribute("data-testid"))).toEqual([`task-card-menu-${ID}`]);
  });

  // @covers FR-01.66
  it("is a link in the list view; its one button is the card menu", () => {
    wrap(<TaskList tasks={[card]} />);
    const row = screen.getByTestId(`task-list-row-${ID}`);
    expect(row.querySelector("a")).not.toBeNull();
    const buttons = row.querySelectorAll("button");
    expect([...buttons].map((b) => b.getAttribute("data-testid"))).toEqual([`task-card-menu-${ID}`]);
  });

  // @covers FR-01.66
  it("opens from a phone row", () => {
    wrap(<PhoneTaskList tasks={[card]} labels={{ backlog: "Backlog", in_progress: "In Progress", done: "Done" }} sort="updated-desc" />);
    expect(screen.getByTestId(`task-list-open-${ID}`).tagName).toBe("BUTTON");
    expect(screen.getByTestId(`task-list-row-${ID}`)).toHaveAttribute("data-nav-item");
  });
});

describe("read-only campaign", () => {
  const campaign: Campaign = {
    slug: "first-campaign",
    intent: "",
    branchStrategy: null,
    expandsTriage: null,
    status: "active",
    steps: [
      { id: "a", slug: "a", title: "First", status: "complete", specPath: null, commit: null, branch: null, planFirst: false },
      { id: "b", slug: "b", title: "Second", status: "pending", specPath: null, commit: null, branch: null, planFirst: false },
    ],
    done: 1,
    total: 2,
    nextPending: { id: "b", specPath: null },
    readOnly: true,
  };
  const project: Project = { id: "p1", name: "p", path: "/p", profile: "node", status: "active", lastActive: "", createdAt: "" };

  // @covers FR-01.33
  it("shows its members without any start or launch", () => {
    wrap(<CampaignLaneCard campaign={campaign} project={project} />);
    expect(screen.getByTestId("campaign-step-b")).toHaveTextContent("Second");
    expect(screen.queryAllByRole("button", { name: /launch|start/i })).toEqual([]);
  });
});

describe("board task list", () => {
  const hook = (version: "1.0" | "2.0", wanted?: boolean) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(queryKeys.projects.all, [{ id: "p1", settings: { shipwrightVersion: version } }]);
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const stored = [{ ...card, taskId: "stored" }];
    return renderHook(() => useWithSwCards(stored, wanted), { wrapper });
  };

  // @covers FR-01.01
  it("adds the cards after the stored tasks for a 2.0 project and asks nothing without one", async () => {
    const list = vi.spyOn(swBoard, "listSwCards").mockResolvedValue([card]);
    vi.spyOn(api, "apiFetch").mockRejectedValue(new Error("offline"));
    const one = hook("1.0");
    expect(one.result.current.map((t) => t.taskId)).toEqual(["stored"]);
    expect(list).not.toHaveBeenCalled();
    const two = hook("2.0");
    await waitFor(() => expect(two.result.current.map((t) => t.taskId)).toEqual(["stored", ID]));
  });

  // @covers FR-01.01
  it("asks for no card where none is shown or counted", () => {
    const list = vi.spyOn(swBoard, "listSwCards").mockResolvedValue([card]);
    vi.spyOn(api, "apiFetch").mockRejectedValue(new Error("offline"));
    expect(hook("2.0", false).result.current.map((t) => t.taskId)).toEqual(["stored"]);
    expect(list).not.toHaveBeenCalled();
  });

  // @covers FR-01.01
  it("says on a card when the cards cannot be fetched", async () => {
    vi.spyOn(swBoard, "listSwCards").mockRejectedValue(new Error("HTTP 500"));
    vi.spyOn(api, "apiFetch").mockRejectedValue(new Error("offline"));
    const { result } = hook("2.0");
    await waitFor(() =>
      expect(result.current.map((t) => t.title)).toContain("Shipwright 2.0 status could not be read: HTTP 500"),
    );
  });
});
