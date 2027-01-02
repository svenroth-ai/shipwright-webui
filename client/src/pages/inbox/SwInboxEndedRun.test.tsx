/*
 * A 2.0 change whose run ended without a recorded stop, in the Inbox: Resume
 * sends no question back, as there is no recorded one to compare. Invented change only.
 */
import { fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { swRevision } from "./useSwDecision";
import { renderInbox, json, rowButton } from "./swInbox.testHarness";

vi.mock("../../hooks/useReminderMail", () => { const r = { isPending: false, data: undefined }; return { useReminderMail: () => r }; });
vi.mock("../../lib/externalApi", async (orig) => ({ ...(await orig<typeof import("../../lib/externalApi")>()), listInbox: vi.fn() }));
vi.mock("../../lib/itemsApi", async (orig) => ({ ...(await orig<typeof import("../../lib/itemsApi")>()), fetchAssistantItems: vi.fn(async () => ({ items: [] })) }));
vi.mock("../../lib/learningsApi", async (orig) => ({ ...(await orig<typeof import("../../lib/learningsApi")>()), fetchFoldReminders: vi.fn(async () => ({ reminders: [] })) }));
vi.mock("../../hooks/useExternalTasks", () => ({ useExternalTasks: vi.fn(() => ({ data: [], isLoading: false })) }));
vi.mock("../../hooks/useReminders", async (orig) => ({
  ...(await orig<typeof import("../../hooks/useReminders")>()),
  useRemindersDue: vi.fn(() => ({ data: { projects: [] }, isLoading: false, isError: false, refetch: vi.fn() })),
}));
vi.mock("../../hooks/useProjects", () => ({ useProjects: vi.fn(() => ({ data: [], isLoading: false })) }));

const ended = { type: "resume" as const, question: "Reviewer unavailable", run: "2027-01-02T10-22-40-724Z" };

describe("a run that ended without a recorded stop, in the Inbox", () => {
  // @covers FR-01.04
  it("is resumed from its row by the task page's route, without a question", async () => {
    const { posts } = renderInbox(json(200, { changeId: "one" }), { action: ended });
    fireEvent.click(await rowButton());
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][0]).toBe("/api/external/projects/p/sw-changes/one/continue");
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual({ type: "resume" });
  });

  // @covers FR-01.04
  it("is another entry when a later run ends with the same words", () => {
    expect(swRevision(ended)).not.toBe(swRevision({ ...ended, run: "2027-01-02T11-00-00-000Z" }));
  });
});
