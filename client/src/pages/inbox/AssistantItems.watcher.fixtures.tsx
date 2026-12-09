/*
 * AssistantItems.watcher.fixtures.tsx - the shared setup of AssistantItems.watcher.test and its split-off parts (pure move, nothing edited).
 */
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, vi } from "vitest";
import InboxPage from "../InboxPage";
import { useExternalInbox } from "../../hooks/useExternalInbox";
import { useExternalTasks } from "../../hooks/useExternalTasks";
import { useProjects } from "../../hooks/useProjects";
import type { AskToolInboxItem, ExternalTask } from "../../lib/externalApi";
import { approveItem, fetchAssistantItems, itemKeys, type AssistantItemView, type WatcherAnswerView } from "../../lib/itemsApi";
import { fetchFoldReminders, learningKeys } from "../../lib/learningsApi";

export const items = vi.mocked(fetchAssistantItems);
export const approve = vi.mocked(approveItem);
export const folds = vi.mocked(fetchFoldReminders);

export const watcher = (over: Partial<WatcherAnswerView> = {}): WatcherAnswerView => ({
  stage: "acts",
  form: "answer",
  proposedAnswer: "Keep it one release, warn on use.",
  why: "a watcher in stage proposes asks to answer the watched session",
  question: "open",
  questionText: "Keep the old --legacy-gate flag for one release, or drop it now?",
  sessionTitle: "Weekly plan",
    answerLength: null,
    answerSha256: null,
    fullAnswer: null,
  ...over,
});

export const watcherItem = (over: Partial<AssistantItemView> = {}, w: Partial<WatcherAnswerView> = {}): AssistantItemView => ({
  itemId: "item-w",
  rev: 1,
  kind: "watcher_answer",
  assistantId: "watcher",
  assistantName: "Campaign assistant",
  at: "2026-12-03T10:00:00Z",
  reason: "a watcher in stage proposes asks to answer the watched session; proposed answer: Keep it one release, warn on use.",
  outputName: null,
  sessionTaskId: "task-7",
  messageText: null,
  messageToName: null,
  work: null, decidedBy: null,
  consentText: null,
  watcher: watcher(w),
  ...over,
});

export const clients = new WeakMap<object, QueryClient>();
export const qcOf = (view: object): QueryClient => clients.get(view)!;

export function renderInbox() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  clients.set(view, qc);
  return view;
}

/**
 * The Inbox as it is when Leadwright answered BEFORE the rows showed (the usual case): the late slot is then on top and a
 * watcher's proposal is placed under its question. A late answer (later than the rows) goes below, plain (FR-01.64).
 */
export async function renderInboxSettled() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await Promise.allSettled([
    qc.prefetchQuery({ queryKey: itemKeys.list, queryFn: fetchAssistantItems }),
    qc.prefetchQuery({ queryKey: learningKeys.reminders, queryFn: fetchFoldReminders }),
  ]);
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/inbox"]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  clients.set(view, qc);
  return view;
}

afterEach(() => {
  vi.clearAllMocks();
  vi.mocked(useExternalInbox).mockImplementation(() => ({ data: [], isLoading: false }) as never);
  vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [], isLoading: false }) as never);
  vi.mocked(useProjects).mockImplementation(() => ({ data: [], isLoading: false }) as never);
});

export const askRow: AskToolInboxItem = {
  kind: "ask_tool",
  taskId: "task-7",
  sessionUuid: "sess-7",
  taskTitle: "Weekly plan",
  toolUseId: "tu-7",
  toolName: "AskUserQuestion",
  input: { questions: [{ question: "Keep the old --legacy-gate flag for one release, or drop it now?", options: [] }] },
  bestEffort: true,
};
export const task7 = { taskId: "task-7", sessionUuid: "sess-7", cwd: "/tmp", pluginDirs: [], title: "Weekly plan", projectId: "proj-a", state: "active", createdAt: "2026-12-03T09:00:00Z", inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 } } as ExternalTask;
export const projA = { id: "proj-a", name: "Project A", path: "/tmp/a", profile: "generic", status: "active", lastActive: "2026-12-03T09:00:00Z", createdAt: "2026-12-03T09:00:00Z" };

/** The board: task-7 in Project A, and (when `withRow`) its session asking a question in the Inbox. */
export function board({ withRow }: { withRow: boolean }) {
  vi.mocked(useExternalInbox).mockImplementation(() => ({ data: withRow ? [askRow] : [], isLoading: false }) as never);
  vi.mocked(useExternalTasks).mockImplementation(() => ({ data: [task7], isLoading: false }) as never);
  vi.mocked(useProjects).mockImplementation(() => ({ data: [projA], isLoading: false }) as never);
}

export const A = (verb: string) => `inbox-assistant-item-actions-item-w-${verb}`;
