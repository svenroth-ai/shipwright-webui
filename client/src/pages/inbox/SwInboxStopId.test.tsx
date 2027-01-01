/* The stop identifier from the Inbox: sent as the entry carried it, and its refusal read as one sentence. */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { listInbox } from "../../lib/externalApi";
import { KEY, confirm, entry, resume, renderInbox, json, rowButton, review } from "./swInbox.testHarness";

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

const stopId = "a".repeat(32);
const GONE = "This question is no longer the open one. The page now shows the current state.";

// @covers FR-01.04
describe("the stop identifier in the Inbox", () => {
  it("goes with Resume", async () => {
    const { posts } = renderInbox(json(200, { changeId: "one" }), { action: { ...resume, stopId } });
    fireEvent.click(await rowButton());
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(JSON.parse(String((posts()[0]![1] as RequestInit).body))).toEqual({ ...resume, stopId });
  });

  it("does not carry what was typed for one stop to the same words asked again", async () => {
    const answer = { type: "answer", decisionId: "d", question: "Which way?" } as const;
    const { posts, read } = renderInbox(json(200, { ok: true }), { action: { ...answer, stopId } });
    fireEvent.click(await screen.findByTestId(`inbox-row-title-${KEY}`));
    fireEvent.change(await screen.findByTestId(`inbox-sw-answer-input-${KEY}`), { target: { value: "Left." } });
    vi.mocked(listInbox).mockResolvedValue([entry({ ...answer, stopId: "b".repeat(32) })]);
    await read();
    await waitFor(() => expect(screen.getByTestId(`inbox-sw-answer-input-${KEY}`)).toHaveValue(""));
    expect(screen.getByTestId(`inbox-sw-send-${KEY}`)).toBeDisabled();
    expect(posts()).toHaveLength(0);
  });

  it("keeps the refusal of an answer over the next stop's question", async () => {
    const answer = { type: "answer", decisionId: "d", question: "Which way?" } as const;
    renderInbox(json(409, { error: GONE, stale: true }), { action: { ...answer, stopId } });
    fireEvent.click(await screen.findByTestId(`inbox-row-title-${KEY}`));
    fireEvent.change(await screen.findByTestId(`inbox-sw-answer-input-${KEY}`), { target: { value: "Left." } });
    vi.mocked(listInbox).mockResolvedValue([entry({ ...answer, question: "Another?", stopId: "b".repeat(32) })]);
    fireEvent.click(screen.getByTestId(`inbox-sw-send-${KEY}`));
    await waitFor(() => expect(screen.getByTestId(`inbox-sw-error-${KEY}`).textContent).toBe(GONE));
  });

  it("goes with an approval, whose refusal stands alone and is not sent again", async () => {
    const { posts } = renderInbox(json(409, { error: GONE, stale: true }), { action: { ...confirm, stopId } });
    fireEvent.click(await review());
    fireEvent.click(await screen.findByTestId(`inbox-sw-approve-${KEY}`));
    expect((await screen.findByTestId(`inbox-sw-error-${KEY}`)).textContent).toBe(GONE);
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(String((posts()[0]![1] as RequestInit).body))).toEqual({ ...confirm, stopId });
  });
});
