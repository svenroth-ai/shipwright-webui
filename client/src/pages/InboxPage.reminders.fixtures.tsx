/*
 * InboxPage.reminders.fixtures.tsx - the shared setup of InboxPage.reminders.test and its split-off parts (pure move, nothing edited).
 */
import { vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import InboxPage from "./InboxPage";
import { useExternalInbox } from "../hooks/useExternalInbox";
import { useExternalTasks } from "../hooks/useExternalTasks";
import { useProjects } from "../hooks/useProjects";
import { useRemindersDue } from "../hooks/useReminders";
import type { ReminderProjectDue } from "../lib/remindersApi";
import { makeProject } from "./inbox/__fixtures__/inbox-fixtures";

// The mail-failure banner is W4's concern; keep it off the wire so the fetch-call assertions below stay exact.
// WU 10's fold reminder likewise: keep it off the wire.
// WU 6's assistant items likewise.

export const mockedInbox = vi.mocked(useExternalInbox);
export const mockedTasks = vi.mocked(useExternalTasks);
export const mockedProjects = vi.mocked(useProjects);
export const mockedDue = vi.mocked(useRemindersDue);

export function wire(projects: ReminderProjectDue[], opts: { isError?: boolean } = {}) {
  mockedInbox.mockReturnValue({ data: [], isLoading: false } as unknown as ReturnType<typeof useExternalInbox>);
  mockedTasks.mockReturnValue({ data: [], isLoading: false } as unknown as ReturnType<typeof useExternalTasks>);
  mockedProjects.mockReturnValue({
    data: [makeProject({ id: "p1", name: "Shipwright WebUI" }), makeProject({ id: "p2", name: "Content Marketing" })],
    isLoading: false,
  } as unknown as ReturnType<typeof useProjects>);
  mockedDue.mockReturnValue({
    data: opts.isError ? undefined : { projects },
    isLoading: false,
    isError: Boolean(opts.isError),
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useRemindersDue>);
}

export function renderPage(url = "/inbox") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <InboxPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

export const fetchMock = vi.fn();

