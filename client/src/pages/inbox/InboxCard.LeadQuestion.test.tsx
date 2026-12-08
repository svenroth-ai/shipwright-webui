/*
 * InboxCard.LeadQuestion.test.tsx — FR-04.17/18/19: the answer form (LeadAnswerPanel, shown in the detail dialog)
 * PATCHes poFeedback with a timestamp, and Dismiss calls the lq-<taskId>
 * dismiss endpoint. Network is a stubbed global fetch (boardColumnApi.test.ts
 * convention).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { LeadAnswerPanel } from "./InboxCard.LeadQuestion";
import type { ExternalTask } from "../../lib/externalApi";
import type { LeadQuestionInboxItem } from "../../lib/leadQuestionApi";

function makeTask(overrides: Partial<ExternalTask> = {}): ExternalTask {
  return {
    taskId: "task-A",
    sessionUuid: "sess-A",
    cwd: "/tmp",
    pluginDirs: [],
    title: "task-A",
    projectId: "proj-a",
    state: "active",
    createdAt: "2026-04-20T00:00:00Z",
    inbox: {
      pendingToolUseIds: [],
      dismissedToolUseIds: [],
      lastProcessedByteOffset: 0,
    },
    ...overrides,
  };
}

const LEAD: LeadQuestionInboxItem = {
  kind: "lead_question",
  taskId: "task-A",
  sessionUuid: "sess-A",
  taskTitle: "task-A",
  questionText: "Are we good to ship?",
};

function renderCard(node: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <Routes>
          <Route path="/inbox" element={node} />
          <Route path="/tasks/:id" element={<div data-testid="task-detail-stub" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// @covers FR-01.04
describe("LeadAnswerPanel", () => {
  afterEach(() => vi.restoreAllMocks());

  it("Send answer PATCHes poFeedback with the typed text plus a timestamp", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ task: makeTask() }),
    });
    vi.stubGlobal("fetch", fetchMock);

    renderCard(<LeadAnswerPanel item={LEAD} itemKey="lq-task-A" />);

    fireEvent.change(screen.getByTestId("inbox-lead-answer-input-lq-task-A"), {
      target: { value: "Yes, proceed." },
    });
    fireEvent.click(screen.getByTestId("inbox-lead-answer-send-lq-task-A"));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/external/tasks/task-A");
    expect(init.method).toBe("PATCH");
    const body = JSON.parse(init.body as string);
    expect(body.poFeedback).toMatch(/^Yes, proceed\.\n\n<!-- answered-at:.+-->$/);
  });

  it("Send answer is disabled for empty/whitespace-only text", () => {
    renderCard(<LeadAnswerPanel item={LEAD} itemKey="lq-task-A" />);
    expect(screen.getByTestId("inbox-lead-answer-send-lq-task-A")).toBeDisabled();

    fireEvent.change(screen.getByTestId("inbox-lead-answer-input-lq-task-A"), {
      target: { value: "   " },
    });
    expect(screen.getByTestId("inbox-lead-answer-send-lq-task-A")).toBeDisabled();
  });

  it("Dismiss calls the lq-<taskId> dismiss endpoint, not the card's navigate", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, taskId: "task-A" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    renderCard(<LeadAnswerPanel item={LEAD} itemKey="lq-task-A" />);
    fireEvent.click(screen.getByTestId("inbox-lead-dismiss-lq-task-A"));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/external/inbox/lq-task-A/dismiss",
      expect.objectContaining({ method: "POST" }),
    );
    // Dismiss must not also navigate to the task (stopPropagation).
    expect(screen.queryByTestId("task-detail-stub")).not.toBeInTheDocument();
  });

  // FR-04.37 outbound (the internal `<!-- lead-question:TYPE -->` marker must
  // never reach this card) is proved server-side, where the stripping
  // actually happens: server/src/external/inbox/_lead.test.ts's
  // `extractLeadQuestionBody` cases. A client-side assertion on already-
  // stripped input would prove nothing about the stripping itself.

  it("shows the 'not the lead' caveat next to Discuss in terminal", () => {
    renderCard(<LeadAnswerPanel item={LEAD} itemKey="lq-task-A" />);
    expect(screen.getByTestId("inbox-lead-discuss-terminal-lq-task-A")).toHaveTextContent(
      "Discuss in terminal",
    );
    expect(screen.getByTestId("inbox-lead-terminal-caveat-lq-task-A")).toHaveTextContent(
      /isn't the lead/i,
    );
  });

  it("Discuss in terminal prewarms the pty and navigates to the task, without also submitting an answer", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    renderCard(<LeadAnswerPanel item={LEAD} itemKey="lq-task-A" />);
    fireEvent.click(screen.getByTestId("inbox-lead-discuss-terminal-lq-task-A"));

    expect(await screen.findByTestId("task-detail-stub")).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/terminal/task-A/spawn",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/external/tasks/task-A",
      expect.anything(),
    );
  });

  it("Take the outcome as the answer focuses the answer field", () => {
    renderCard(<LeadAnswerPanel item={LEAD} itemKey="lq-task-A" />);
    fireEvent.click(screen.getByTestId("inbox-lead-take-outcome-lq-task-A"));
    expect(screen.getByTestId("inbox-lead-answer-input-lq-task-A")).toHaveFocus();
  });

  // Code-review finding (iterate-2026-09-08-lead-question-discuss-terminal):
  // the card's own Enter/Space-to-navigate keydown handler must not swallow
  // a bubbled keydown from a nested button — that would both cancel the
  // button's native Enter-triggers-click activation (making it keyboard-
  // unreachable) and navigate away instead.
  it("pressing Enter on a nested button does not navigate away or swallow its own action", () => {
    renderCard(<LeadAnswerPanel item={LEAD} itemKey="lq-task-A" />);
    fireEvent.keyDown(screen.getByTestId("inbox-lead-take-outcome-lq-task-A"), {
      key: "Enter",
    });
    expect(screen.queryByTestId("task-detail-stub")).not.toBeInTheDocument();
  });

  it("presents no thread/round affordance -- one answer field, no round counter or reply history", () => {
    const { container } = renderCard(<LeadAnswerPanel item={LEAD} itemKey="lq-task-A" />);
    expect(container.querySelectorAll("textarea")).toHaveLength(1);
    expect(screen.queryByTestId(/round|thread/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/round \d|reply history|previous answer/i)).not.toBeInTheDocument();
  });
});

// @covers FR-01.38
describe("LeadAnswerPanel rebuilt around a send", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const input = () => screen.getByTestId("inbox-lead-answer-input-lq-task-A");
  const send = () => screen.getByTestId("inbox-lead-answer-send-lq-task-A");

  /** One client across mounts, as in the app. */
  function mounter() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return (item: LeadQuestionInboxItem = LEAD) =>
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <LeadAnswerPanel item={item} itemKey="lq-task-A" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
  }

  it("cannot be sent twice by reopening while it is on its way, and is cleared when it lands", async () => {
    let land: () => void = () => {};
    const fetchMock = vi.fn(
      () => new Promise((resolve) => (land = () => resolve({ ok: true, json: async () => ({ task: makeTask() }) }))),
    );
    vi.stubGlobal("fetch", fetchMock);
    const mount = mounter();
    const first = mount();
    fireEvent.change(input(), { target: { value: "Yes, proceed." } });
    fireEvent.click(send());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    first.unmount();

    mount();
    expect(input()).toHaveValue("Yes, proceed.");
    expect(send()).toBeDisabled();
    expect(send().textContent).toContain("Sending");
    fireEvent.click(send());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    land();
    await waitFor(() => expect(input()).toHaveValue(""));
  });

  it("starts empty for a new question on the same task", () => {
    const mount = mounter();
    const first = mount();
    fireEvent.change(input(), { target: { value: "for the first round" } });
    first.unmount();
    const same = mount();
    expect(input()).toHaveValue("for the first round");
    same.unmount();
    mount({ ...LEAD, questionText: "And the changelog?" });
    expect(input()).toHaveValue("");
  });

  it("Dismiss forgets the typed answer, also when the panel is gone by then", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
    const mount = mounter();
    const first = mount();
    fireEvent.change(input(), { target: { value: "never mind" } });
    fireEvent.click(screen.getByTestId("inbox-lead-dismiss-lq-task-A"));
    first.unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    mount();
    expect(input()).toHaveValue("");
  });
});
