/*
 * A Shipwright 2.0 stop that only needs resuming: Resume from any of the four
 * places, what is sent, the hold after a lost reply and how a refusal reads; and
 * what is said when an answer is recorded but no run started. Invented changes only.
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { listInbox } from "../../lib/externalApi";
import { dismissToast, getToasts } from "../../lib/undoToast";
import { KEY, resume, entry, renderInbox, json, rowButton, review, swipe } from "./swInbox.testHarness";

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

// @covers FR-01.04
describe("a Shipwright 2.0 stop that only needs resuming", () => {
  const options = { action: resume };
  afterEach(() => getToasts().forEach((t) => dismissToast(t.id)));

  it("counts as awaiting the operator, not as a notice", async () => {
    renderInbox(json(200, { ok: true }), options);
    expect(await screen.findByTestId(`inbox-chip-${KEY}`)).toHaveTextContent("awaiting reply");
  });

  it("goes the task page's way, which also starts the run, and drops the row", async () => {
    const { posts } = renderInbox(json(200, { changeId: "one" }), { ...options, phone: true });
    fireEvent.click(await screen.findByTestId(`inbox-row-${KEY}-more`));
    vi.mocked(listInbox).mockResolvedValue([]);
    fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-menu-resume`));
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-title-${KEY}`)).toBeNull());
    expect(posts().map(([url]) => url)).toEqual(["/api/external/projects/p/sw-changes/one/continue"]);
    expect(getToasts()).toEqual([]);
  });

  it("still says why when the stop is gone but the run did not go on", async () => {
    renderInbox(json(409, { error: "The change was resumed, but its run stopped at once: no model" }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([]);
    fireEvent.click(button);
    await waitFor(() => expect(getToasts().map((t) => t.message)).toEqual(["The change was resumed, but its run stopped at once: no model"]));
  });

  it("shows no notice after a refusal that leaves the row", async () => {
    renderInbox(json(409, { error: "refused" }), options);
    fireEvent.click(await rowButton());
    await screen.findByTestId(`inbox-row-decision-${KEY}-error`);
    expect(getToasts()).toEqual([]);
  });

  it("resumes from the row button once and is held while in flight", async () => {
    const { posts } = renderInbox(() => new Promise<Response>(() => {}), options);
    const button = await rowButton();
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveTextContent("Resuming…");
    fireEvent.click(button);
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual(resume);
    expect(screen.queryByTestId(`inbox-detail-${KEY}`)).toBeNull();
    fireEvent.click(screen.getByTestId(`inbox-row-title-${KEY}`));
    expect(screen.getByTestId(`inbox-sw-resume-${KEY}`)).toBeDisabled();
  });

  it("offers the same Resume behind the three dots", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), { ...options, phone: true });
    fireEvent.click(await screen.findByTestId(`inbox-row-${KEY}-more`));
    expect(screen.getByTestId(`inbox-row-${KEY}-menu-details`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-menu-resume`));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("offers it behind a swipe, which itself sends nothing", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), { ...options, phone: true });
    swipe(await screen.findByTestId(`inbox-row-title-${KEY}`), 40, 380);
    expect(posts()).toHaveLength(0);
    await act(async () => void fireEvent.click(screen.getByTestId(`inbox-row-${KEY}-swipe-resume`)));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("resumes from the details", async () => {
    const { posts } = renderInbox(json(200, { ok: true }), options);
    fireEvent.click(await screen.findByTestId(`inbox-row-title-${KEY}`));
    fireEvent.click(screen.getByTestId(`inbox-sw-resume-${KEY}`));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("holds after a write that did not finish", async () => {
    renderInbox(json(409, { error: "The sw resume command did not finish.", outcomeUnknown: true }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(button);
    expect(await screen.findByTestId(`inbox-row-decision-${KEY}-held`)).toBeInTheDocument();
    expect(await rowButton()).toBeDisabled();
  });

  it("shows a refusal, does not hold and does not retry", async () => {
    const { posts } = renderInbox(json(409, { error: "Commit pending changes" }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(button);
    expect(await screen.findByTestId(`inbox-row-decision-${KEY}-error`)).toHaveTextContent(/^Commit pending changes$/);
    await waitFor(() => expect(screen.getByTestId(`inbox-row-resume-${KEY}`)).toBeEnabled());
    expect(screen.queryByTestId(`inbox-row-decision-${KEY}-held`)).toBeNull();
    expect(posts()).toHaveLength(1);
  });

  it("drops the reason when the stop changes a second time", async () => {
    const { read } = renderInbox(json(409, { error: "refused" }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([entry({ ...resume, question: "second" })]);
    fireEvent.click(button);
    await screen.findByTestId(`inbox-row-decision-${KEY}-error`);
    await waitFor(() => expect(screen.getByTestId(`inbox-row-resume-${KEY}`)).toBeEnabled());
    vi.mocked(listInbox).mockResolvedValue([entry({ ...resume, question: "third" })]);
    await read();
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-decision-${KEY}-error`)).toBeNull());
  });

  it("does not carry a refusal to a stop that appears after the entry was gone", async () => {
    const { read } = renderInbox(json(409, { error: "refused" }), options);
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([]);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-resume-${KEY}`)).toBeNull());
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
    vi.mocked(listInbox).mockResolvedValue([entry({ ...resume, question: "later" })]);
    await read();
    expect(await rowButton()).toBeEnabled();
    expect(screen.queryByTestId(`inbox-row-decision-${KEY}-error`)).toBeNull();
  });
});

// @covers FR-01.04
describe("words that would vanish with the row", () => {
  afterEach(() => getToasts().forEach((t) => dismissToast(t.id)));

  it("says that a cut-off resume may or may not have happened", async () => {
    const cut = "The resume command did not finish. It is not known whether it resumed; check the change.";
    renderInbox(json(409, { error: cut, outcomeUnknown: true }), { action: resume });
    const button = await rowButton();
    vi.mocked(listInbox).mockResolvedValue([]);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByTestId(`inbox-row-resume-${KEY}`)).toBeNull());
    expect(getToasts().map((t) => t.message)).toEqual([cut]);
  });

  it("says why no run started after a recorded answer", async () => {
    renderInbox(json(200, { ok: true, notice: "A run is already working on this change." }));
    fireEvent.click(await review());
    fireEvent.click(screen.getByTestId(`inbox-sw-approve-${KEY}`));
    await waitFor(() => expect(getToasts().map((t) => t.message)).toEqual(["A run is already working on this change."]));
  });
});
