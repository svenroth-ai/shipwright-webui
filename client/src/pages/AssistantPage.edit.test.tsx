/*
 * AssistantPage.edit.test.tsx — the assistant page's Edit dialogs, the
 * direct stage switch and the control Fix (assistant-sessions WU 9B, AS-14,
 * AS-9) in jsdom: the page's reads are mocked, every write goes through a
 * stubbed fetch, so the request the server would get is asserted as sent.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import AssistantPage from "./AssistantPage";
import { fetchLeadLearnings, fetchLeadsRoster, fetchOrgChart } from "../lib/orgApi";
import { fetchAssistantControl, fetchAssistantPage, fetchAssistantSkillText, type AssistantPageView } from "../lib/assistantApi";
import { ApiError } from "../lib/externalApi";
import { fetchLearningList } from "../lib/learningsApi";
import { resetCheckTaskMemory } from "../components/org/assistant/AssistantControlFix";

vi.mock("../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/orgApi")>();
  return { ...actual, fetchOrgChart: vi.fn(), fetchLeadsRoster: vi.fn(), fetchLeadLearnings: vi.fn() };
});
vi.mock("../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/learningsApi")>();
  return { ...actual, fetchLearningList: vi.fn() };
});
vi.mock("../lib/assistantApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/assistantApi")>();
  return { ...actual, fetchAssistantPage: vi.fn(), fetchAssistantSkillText: vi.fn(), fetchAssistantControl: vi.fn() };
});

const page = vi.mocked(fetchAssistantPage);
const control = vi.mocked(fetchAssistantControl);

function view(over: Partial<AssistantPageView> = {}): AssistantPageView {
  return {
    id: "planner",
    rev: 4,
    name: "Content planner",
    skill: "content-planner",
    reportsTo: { id: "boss", name: "Head of content" },
    manages: [],
    stage: "proposes",
    status: "active",
    wake: { schedule: "0 8 * * 1-5", event: null, from: null },
    output: "content plan",
    approver: null,
    trustsApprover: false,
    approvedInARow: null,
    readRoots: [],
    writeRoots: ["C:/content/drafts"],
    budgetUsd: 20,
    finished: [],
    finishedTotal: 0,
    finishedError: null,
    ...over,
  };
}

const CHART = {
  version: 1,
  po: "you",
  leads: {
    planner: { domain: "planner", name: "Content planner", reports_to: "boss", manages: [], skill: "content-planner", stage: "proposes", status: "active", output: "content plan" },
    writer: { domain: "writer", name: "Content writer", reports_to: "planner", manages: [], skill: "content-writer", stage: "acts", status: "active", output: "post" },
  },
};

type Reply = { status: number; body: unknown };
type Calls = Array<{ url: string; method: string; body: unknown; headers: Record<string, string> }>;

function stubFetch(routes: Record<string, Reply | (() => Reply | Promise<Reply>)>): Calls {
  const calls: Calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: (init?.headers ?? {}) as Record<string, string> });
      const key = Object.keys(routes)
        .filter((k) => `${method} ${url}`.startsWith(k))
        .sort((a, b) => b.length - a.length)[0];
      if (!key) return { ok: false, status: 404, json: async () => ({ error: "not_stubbed" }) };
      const r = routes[key];
      const { status, body } = typeof r === "function" ? await r() : r;
      return { ok: status < 300, status, json: async () => body };
    }),
  );
  return calls;
}

/** Only the writes: the page's other sections read through fetch too. */
function posts(calls: Calls): Calls {
  return calls.filter((c) => c.method === "POST");
}

function setup(pageView = view(), underControl = false) {
  vi.mocked(fetchOrgChart).mockResolvedValue(CHART as never);
  vi.mocked(fetchLeadsRoster).mockResolvedValue({ leads: [] });
  vi.mocked(fetchLeadLearnings).mockResolvedValue("");
  vi.mocked(fetchLearningList).mockResolvedValue({ lines: [], unfolded: 0, listHash: "0123456789abcdef", remind: false });
  vi.mocked(fetchAssistantSkillText).mockResolvedValue("# Content planner");
  page.mockResolvedValue(pageView);
  control.mockResolvedValue({ underControl, changedSinceControl: false });
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/org/assistants/planner"]}>
        <Routes>
          <Route path="/org/assistants/:assistantId" element={<AssistantPage />} />
          <Route path="/org" element={<div data-testid="org-page" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  resetCheckTaskMemory();
});

describe("AssistantPage — Edit dialogs (WU 9B, AS-14)", () => {
  // @covers FR-01.71
  it("a wake change another writer beat shows 412 and the assistant as it is now; nothing typed is written, and Start again reloads from it", async () => {
    setup();
    const calls = stubFetch({
      "GET /api/org/assistants/wake-options": { status: 200, body: { options: [{ type: "task_done", from: null, label: "A task is done", sourceStatus: null }] } },
      "POST /api/org/leads/planner/settings/wake-output": {
        status: 412,
        body: {
          error: "conflict",
          current: { rev: 6, skill: "content-planner", stage: "acts", status: "active", wakeSchedule: "0 9 * * *", wakeEvent: null, wakeFrom: null, output: "weekly plan", approver: "you", readRoots: [], writeRoots: [], budgetUsd: null },
        },
      },
    });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-edit-wakes"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-wake-output");
    expect(within(dialog).getByTestId("assistant-wizard-output")).toHaveValue("content plan");
    fireEvent.click(within(dialog).getByTestId("assistant-wizard-wake-event"));
    await waitFor(() => expect(within(dialog).getByTestId("assistant-wizard-event")).not.toBeDisabled());
    fireEvent.change(within(dialog).getByTestId("assistant-wizard-event"), { target: { value: "task_done|" } });
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    const conflict = await within(dialog).findByTestId("assistant-edit-conflict");
    expect(conflict).toHaveTextContent("412");
    expect(conflict).toHaveTextContent("Nothing you entered was saved");
    const state = within(conflict).getByTestId("assistant-edit-conflict-state");
    expect(state).toHaveTextContent("On a schedule (0 9 * * *)");
    expect(state).toHaveTextContent("weekly plan");
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/api/org/leads/planner/settings/wake-output");
    expect(post.body).toEqual({ rev: 4, change: { wake: { event: { type: "task_done" } }, outputName: "content plan" } });
    // The picker for an existing assistant is its own (`wake options <id>`), never the new-assistant one.
    expect(calls.find((c) => c.url.startsWith("/api/org/assistants/wake-options"))?.url).toBe("/api/org/assistants/wake-options?for=planner");
    fireEvent.click(within(dialog).getByTestId("assistant-edit-restart"));
    expect(within(dialog).queryByTestId("assistant-edit-conflict")).toBeNull();
    expect(within(dialog).getByTestId("assistant-wizard-output")).toHaveValue("weekly plan");
    expect(within(dialog).getByTestId("assistant-wizard-schedule")).toHaveValue("current");
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "POST")[1].body).toEqual({ rev: 6, change: { wake: { schedule: "0 9 * * *" }, outputName: "weekly plan" } });
  });

  // @covers FR-01.71
  it("a saved edit closes the dialog and the page reads the assistant again", async () => {
    setup();
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/budget": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-edit-budget"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-budget");
    fireEvent.change(within(dialog).getByTestId("assistant-wizard-budget"), { target: { value: "0" } });
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    expect(within(dialog).getByTestId("assistant-edit-blocker")).toHaveTextContent("positive number");
    fireEvent.change(within(dialog).getByTestId("assistant-wizard-budget"), { target: { value: "" } });
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    await waitFor(() => expect(screen.queryByTestId("assistant-edit-dialog-budget")).toBeNull());
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { usd: null } });
    await waitFor(() => expect(page.mock.calls.length).toBeGreaterThanOrEqual(2));
    // A dialog without a wake picker spawns no `wake options` (code review).
    expect(calls.some((c) => c.url.includes("wake-options"))).toBe(false);
  });

  // @covers FR-01.71
  it("the approver Edit offers you or the assistant it reports to, and sends that assistant's id", async () => {
    setup();
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/approver": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-edit-approved-by"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-approver");
    const select = within(dialog).getByTestId("assistant-wizard-approver");
    expect(within(select).getByText("Head of content, the assistant above it")).toBeTruthy();
    fireEvent.change(select, { target: { value: "superior" } });
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { approver: "boss" } });
  });

  // @covers FR-01.71
  it("the stage switches directly on its row with the page's rev (raising it asks once first); a lost race says 412", async () => {
    setup();
    let reply: Reply = { status: 200, body: { id: "planner", rev: 5, changed: true } };
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/stage": () => reply });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-stage-acts"));
    expect(screen.getByTestId("assistant-stage-confirm")).toHaveTextContent("act on its own");
    fireEvent.click(screen.getByTestId("assistant-stage-confirm-no"));
    expect(screen.queryByTestId("assistant-stage-confirm")).toBeNull();
    expect(posts(calls)).toHaveLength(0);
    fireEvent.click(screen.getByTestId("assistant-stage-acts"));
    fireEvent.click(screen.getByTestId("assistant-stage-confirm-yes"));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { stage: "acts" } });
    reply = { status: 412, body: { error: "conflict", current: null } };
    fireEvent.click(screen.getByTestId("assistant-stage-watches"));
    expect(await screen.findByTestId("assistant-stage-error")).toHaveTextContent("412");
  });

  // @covers FR-01.71
  it("status changes on its row (mockup 07): Make inactive is one click; Archive asks once and then leaves for the Org page", async () => {
    setup();
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/status": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-status-deactivate"));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { status: "inactive" } });
    fireEvent.click(screen.getByTestId("assistant-status-archive"));
    expect(screen.getByTestId("assistant-status-archive-confirm")).toHaveTextContent("Restore is on the Org page");
    fireEvent.click(screen.getByTestId("assistant-status-archive-no"));
    expect(posts(calls)).toHaveLength(1);
    fireEvent.click(screen.getByTestId("assistant-status-archive"));
    fireEvent.click(screen.getByTestId("assistant-status-archive-yes"));
    expect(await screen.findByTestId("org-page")).toBeTruthy();
    expect(posts(calls)[1].body).toEqual({ rev: 4, change: { status: "archived" } });
  });

  // @covers FR-01.71
  it("an inactive assistant offers Make active", async () => {
    setup(view({ status: "inactive" }));
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/status": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-status-activate"));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { status: "active" } });
  });
});

describe("AssistantPage — the skill Edit (WU 9B, AS-14: a skill change always goes through the skill check)", () => {
  // @covers FR-01.71
  it("cannot save another skill before its check's result is shown; then saves exactly the skill the check reported", async () => {
    setup();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const calls = stubFetch({
      "GET /api/org/assistants/skill-check": async () => {
        await gate;
        return { status: 200, body: { skill: "content-writer", durationMs: 10, intent: { purpose: "Writes posts.", capabilities: [], scenarios: [], nonGoals: [] }, underControl: true, changedSinceControl: false } };
      },
      "POST /api/org/leads/planner/settings/skill": { status: 200, body: { id: "planner", rev: 5, changed: true } },
    });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-skill-edit"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-skill");
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    fireEvent.click((await within(dialog).findAllByTestId("assistant-wizard-skill-opt"))[0]);
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    expect(within(dialog).getByTestId("assistant-skill-check-needed")).toHaveTextContent("always goes through the skill check");
    fireEvent.click(within(dialog).getByTestId("assistant-skill-check-run"));
    expect(await within(dialog).findByTestId("assistant-skill-check-pending")).toBeTruthy();
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    release();
    expect(await within(dialog).findByTestId("assistant-skill-check-result")).toHaveTextContent("Writes posts.");
    const save = within(dialog).getByTestId("assistant-edit-save");
    expect(save).toHaveTextContent("Use /content-writer");
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ rev: 4, change: { skill: "content-writer" } });
    expect(calls.find((c) => c.url.includes("skill-check?"))?.url).toContain("target=writer");
  });

  // @covers FR-01.71
  it("reopening the skill Edit and checking the same skill again runs the check again, never a cached result", async () => {
    setup();
    const calls = stubFetch({
      "GET /api/org/assistants/skill-check": { status: 200, body: { skill: "content-writer", durationMs: 10, intent: { purpose: "Writes posts.", capabilities: [], scenarios: [], nonGoals: [] }, underControl: true, changedSinceControl: false } },
    });
    renderPage();
    const checkOnce = async () => {
      fireEvent.click(await screen.findByTestId("assistant-skill-edit"));
      const dialog = await screen.findByTestId("assistant-edit-dialog-skill");
      fireEvent.click((await within(dialog).findAllByTestId("assistant-wizard-skill-opt"))[0]);
      fireEvent.click(within(dialog).getByTestId("assistant-skill-check-run"));
      await within(dialog).findByTestId("assistant-skill-check-result");
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(screen.queryByTestId("assistant-edit-dialog-skill")).toBeNull());
    };
    await checkOnce();
    await checkOnce();
    expect(calls.filter((c) => c.url.includes("/skill-check?"))).toHaveLength(2);
  });

  // @covers FR-01.71
  it("runs the skill check's model step for this assistant from the job Edit, and reopening the dialog does not offer a second task", async () => {
    setup();
    const calls = stubFetch({ "POST /api/org/assistants/skill-check-task": { status: 200, body: { taskId: "0b3c9a8e-0000-4000-8000-000000000001", skill: "content-planner", assistant: "planner" } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-skill-edit"));
    fireEvent.click(await screen.findByTestId("assistant-skill-model-step"));
    expect(await screen.findByTestId("assistant-skill-model-step-created")).toHaveTextContent("on the board");
    expect(posts(calls)[0].body).toEqual({ skill: "planner" });
    fireEvent.keyDown(screen.getByTestId("assistant-edit-dialog-skill"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("assistant-edit-dialog-skill")).toBeNull());
    fireEvent.click(screen.getByTestId("assistant-skill-edit"));
    expect(await screen.findByTestId("assistant-skill-model-step-created")).toBeTruthy();
    expect(screen.queryByTestId("assistant-skill-model-step")).toBeNull();
    expect(posts(calls)).toHaveLength(1);
  });
});

describe("AssistantPage — the control hint's Fix (WU 9B)", () => {
  // @covers FR-01.71
  it("Fix creates a skill-check task with control on for this assistant and says it is on the board", async () => {
    setup(view(), false);
    const calls = stubFetch({ "POST /api/org/assistants/skill-check-task": { status: 200, body: { taskId: "0b3c9a8e-0000-4000-8000-000000000001", skill: "content-planner", assistant: "planner" } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-control-fix"));
    expect(await screen.findByTestId("assistant-control-fix-created")).toHaveTextContent("with control on is on the board");
    expect(posts(calls)[0].body).toEqual({ skill: "planner", control: true });
    expect(posts(calls)[0].headers["x-shipwright-client"]).toBe("wizard");
  });

  // @covers FR-01.71
  it("a Fix whose outcome is unknown stays disabled and points to the board", async () => {
    setup(view(), false);
    const calls = stubFetch({ "POST /api/org/assistants/skill-check-task": { status: 502, body: { error: "leadwright_transport_failed", outcomeUnknown: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-control-fix"));
    expect(await screen.findByTestId("assistant-control-fix-error")).toHaveTextContent("Look for the task on the board");
    expect(screen.getByTestId("assistant-control-fix")).toBeDisabled();
    expect(posts(calls)).toHaveLength(1);
  });

  // @covers FR-01.71
  it("a Fix whose request never got an answer counts as unknown: disabled, pointing to the board", async () => {
    setup(view(), false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-control-fix"));
    expect(await screen.findByTestId("assistant-control-fix-error")).toHaveTextContent("not known whether this was applied. Look for the task on the board");
    expect(screen.getByTestId("assistant-control-fix")).toBeDisabled();
  });

  // @covers FR-01.71
  it("without control checks set up in Leadwright, Fix is not offered and the page says why", async () => {
    setup();
    control.mockRejectedValue(new ApiError("leadwright_failed", 502, { reason: "skill-check-root-unset" }));
    renderPage();
    expect(await screen.findByTestId("assistant-control-unset")).toHaveTextContent("Control checks are not set up in Leadwright");
    expect(screen.queryByTestId("assistant-control-fix")).toBeNull();
  });
});
