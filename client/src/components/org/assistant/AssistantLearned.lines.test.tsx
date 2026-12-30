/*
 * AssistantLearned.lines.test.tsx — Edit and Remove on "What it learned"
 * (assistant-sessions WU 14C, AS-11): the line is named by its number and the
 * hash the list showed, a stale line is a 412 whose current lines replace the
 * list at once, nothing is applied unseen, one change runs at a time, and a
 * line Leadwright does not read can only be removed.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantLearned, foldErrorText } from "./AssistantLearned";
import { learningLineWords } from "./AssistantLearnedLine";
import { editLearningLine, fetchLearningList, foldLearnings, learningKeys, removeLearningLine, type LearningListView } from "../../../lib/learningsApi";
import { fetchLeadLearnings } from "../../../lib/orgApi";
import { ApiError } from "../../../lib/externalApi";

vi.mock("../../../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/learningsApi")>();
  return { ...actual, fetchLearningList: vi.fn(), reconcileLearnings: vi.fn().mockResolvedValue({ promoted: 0, pending: 0, tooLong: 0 }), foldLearnings: vi.fn(), editLearningLine: vi.fn(), removeLearningLine: vi.fn() };
});
vi.mock("../../../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/orgApi")>();
  return { ...actual, fetchLeadLearnings: vi.fn() };
});

const list = vi.mocked(fetchLearningList);
const fold = vi.mocked(foldLearnings);
const edit = vi.mocked(editLearningLine);
const remove = vi.mocked(removeLearningLine);
const raw = vi.mocked(fetchLeadLearnings);

const hashOf = (n: number) => `${n}`.repeat(16).slice(0, 16);
const LIST_HASH = "0123456789abcdef";
const line = (n: number, over: Record<string, unknown> = {}) => ({ line: n, text: `- 2026-11-0${n}: thing ${n} → task-${n}`, hash: hashOf(n), folded: false, valid: true, ...over });
const view = (lines: ReturnType<typeof line>[], remind = false): LearningListView => ({ lines, unfolded: lines.filter((l) => !l.folded).length, listHash: LIST_HASH, remind });

function renderLearned() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  render(
    <QueryClientProvider client={qc}>
      <AssistantLearned id="planner" />
    </QueryClientProvider>,
  );
  return { qc, invalidate };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("AssistantLearned — Edit a line (WU 14C)", () => {
  // @covers FR-01.71
  it("opens the line's words, sends only the new words with the line number and hash, and shows the reply as the new list without another list call", async () => {
    list.mockResolvedValue(view([line(1), line(2)]));
    edit.mockResolvedValue(view([line(1), line(2, { text: "- 2026-11-02: better words → task-2", hash: "abcdefabcdefabcd" })]));
    const { invalidate } = renderLearned();
    await screen.findByTestId("assistant-learned-line-2");

    fireEvent.click(screen.getByTestId("assistant-learned-edit-2"));
    const input = screen.getByTestId("assistant-learned-edit-input-2") as HTMLTextAreaElement;
    expect(input.value).toBe("thing 2");
    // Unchanged words cannot be saved.
    expect((screen.getByTestId("assistant-learned-save-2") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "  better \r\n\n  words  " } });
    fireEvent.click(screen.getByTestId("assistant-learned-save-2"));

    await waitFor(() => expect(edit).toHaveBeenCalledWith("planner", { line: 2, hash: hashOf(2), text: "better words" }));
    expect(await screen.findByText("better words")).toBeVisible();
    const original = screen.getByText("- 2026-11-02: better words → task-2");
    expect(original).not.toBeVisible();
    fireEvent.click(screen.getAllByText("Source details")[1]);
    expect(original).toBeVisible();
    expect(screen.getByTestId("assistant-line-done").textContent).toBe("Saved line 2.");
    expect(screen.queryByTestId("assistant-learned-edit-input-2")).toBeNull();
    expect(list).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: learningKeys.reminders });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: learningKeys.all("planner") });
  });

  // @covers FR-01.71
  it("closes the editor after a successful save even when Leadwright kept the same line (same hash, changed false)", async () => {
    list.mockResolvedValue(view([line(1), line(2)]));
    edit.mockResolvedValue(view([line(1), line(2)]));
    renderLearned();
    await screen.findByTestId("assistant-learned-line-2");
    fireEvent.click(screen.getByTestId("assistant-learned-edit-2"));
    fireEvent.change(screen.getByTestId("assistant-learned-edit-input-2"), { target: { value: "thing two" } });
    fireEvent.click(screen.getByTestId("assistant-learned-save-2"));
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId("assistant-learned-edit-input-2")).toBeNull());
  });

  // @covers FR-01.71
  it("Cancel leaves the line alone and sends nothing", async () => {
    list.mockResolvedValue(view([line(1)]));
    renderLearned();
    await screen.findByTestId("assistant-learned-line-1");
    fireEvent.click(screen.getByTestId("assistant-learned-edit-1"));
    fireEvent.change(screen.getByTestId("assistant-learned-edit-input-1"), { target: { value: "other" } });
    fireEvent.click(screen.getByTestId("assistant-learned-cancel-1"));
    expect(screen.queryByTestId("assistant-learned-edit-input-1")).toBeNull();
    expect(edit).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("a stale line is a 412 with the current lines: they replace the list at once, with no further list call, and the operator is told nothing was saved", async () => {
    list.mockResolvedValue(view([line(1), line(2)], true));
    const current = { lines: [line(1), line(2, { text: "- 2026-11-02: someone else's words → task-2", hash: "feedfeedfeedfeed" })], unfolded: 2, listHash: "fedcba9876543210" };
    edit.mockRejectedValue(new ApiError("conflict", 412, { error: "conflict", current }));
    const { qc } = renderLearned();
    await screen.findByTestId("assistant-learned-line-2");
    fireEvent.click(screen.getByTestId("assistant-learned-edit-2"));
    fireEvent.change(screen.getByTestId("assistant-learned-edit-input-2"), { target: { value: "my words" } });
    fireEvent.click(screen.getByTestId("assistant-learned-save-2"));

    expect((await screen.findByTestId("assistant-line-error")).textContent).toBe("That line changed since you saw it, so nothing was saved. The list below is current.");
    expect(await screen.findByText("someone else's words")).toBeVisible();
    expect(list).toHaveBeenCalledTimes(1);
    // The new list kept what it cannot know from the 412 (the reminder flag), and its hash is the 412's.
    expect(qc.getQueryData<LearningListView>(learningKeys.list("planner"))).toMatchObject({ listHash: "fedcba9876543210", remind: true });
    // The editor of the changed line is gone (the line's hash changed), so nothing is sent from a stale box.
    expect(screen.queryByTestId("assistant-learned-edit-input-2")).toBeNull();
  });

  // @covers FR-01.71
  it("a failure without current lines reads the list again, and says why the words were refused in plain words", async () => {
    list.mockResolvedValueOnce(view([line(1)])).mockResolvedValue(view([line(1)]));
    edit.mockRejectedValue(new ApiError("validation", 422, { error: "validation" }));
    renderLearned();
    await screen.findByTestId("assistant-learned-line-1");
    fireEvent.click(screen.getByTestId("assistant-learned-edit-1"));
    fireEvent.change(screen.getByTestId("assistant-learned-edit-input-1"), { target: { value: "x".repeat(700) } });
    fireEvent.click(screen.getByTestId("assistant-learned-save-1"));
    expect((await screen.findByTestId("assistant-line-error")).textContent).toMatch(/did not accept those words/);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  // @covers FR-01.71
  it("offers no Edit for a line Leadwright does not read: it is muted, marked, and can only be removed", async () => {
    list.mockResolvedValue(view([line(1, { text: "- no date here", valid: false }), line(2)]));
    renderLearned();
    await screen.findByTestId("assistant-learned-line-1");
    expect(screen.getByTestId("assistant-learned-unread-1").textContent).toBe("Not read");
    expect(screen.getByTestId("assistant-learned-line-1").getAttribute("data-valid")).toBe("false");
    expect(screen.queryByTestId("assistant-learned-edit-1")).toBeNull();
    expect(screen.getByTestId("assistant-learned-remove-1")).toBeTruthy();
    expect(screen.getByTestId("assistant-learned-edit-2")).toBeTruthy();
  });
});

describe("AssistantLearned — Remove a line (WU 14C)", () => {
  // @covers FR-01.71
  it("asks once more in the line, then sends the line number and hash, and the reply is the new list", async () => {
    list.mockResolvedValue(view([line(1), line(2), line(3)]));
    remove.mockResolvedValue(view([line(1), line(3)]));
    renderLearned();
    await screen.findByTestId("assistant-learned-line-2");
    fireEvent.click(screen.getByTestId("assistant-learned-remove-2"));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("assistant-learned-remove-cancel-2"));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("assistant-learned-remove-2"));
    fireEvent.click(screen.getByTestId("assistant-learned-remove-confirm-2"));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("planner", { line: 2, hash: hashOf(2) }));
    await waitFor(() => expect(screen.getByTestId("assistant-line-done").textContent).toBe("Removed line 2."));
    expect(list).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("while a change runs every Edit, Remove and Fold is off, and the pending line says so", async () => {
    list.mockResolvedValue(view([line(1), line(2)]));
    let finish: (v: LearningListView) => void = () => {};
    remove.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderLearned();
    await screen.findByTestId("assistant-learned-line-1");
    fireEvent.click(screen.getByTestId("assistant-learned-remove-1"));
    fireEvent.click(screen.getByTestId("assistant-learned-remove-confirm-1"));
    await waitFor(() => expect(screen.getByTestId("assistant-learned-remove-1").textContent).toBe("Working…"));
    for (const id of ["assistant-learned-edit-1", "assistant-learned-edit-2", "assistant-learned-remove-1", "assistant-learned-remove-2", "assistant-fold"]) {
      expect((screen.getByTestId(id) as HTMLButtonElement).disabled, id).toBe(true);
    }
    await act(async () => finish(view([line(2)])));
    await waitFor(() => expect((screen.getByTestId("assistant-learned-edit-2") as HTMLButtonElement).disabled).toBe(false));
  });

  // @covers FR-01.71
  it("a removal whose line changed since is a 412: the current lines are shown and nothing is claimed as removed", async () => {
    list.mockResolvedValue(view([line(1), line(2)]));
    remove.mockRejectedValue(new ApiError("conflict", 412, { error: "conflict", current: { lines: [line(1)], unfolded: 1, listHash: "fedcba9876543210" } }));
    renderLearned();
    await screen.findByTestId("assistant-learned-line-2");
    fireEvent.click(screen.getByTestId("assistant-learned-remove-2"));
    fireEvent.click(screen.getByTestId("assistant-learned-remove-confirm-2"));
    expect((await screen.findByTestId("assistant-line-error")).textContent).toBe("That line changed since you saw it, so nothing was removed. The list below is current.");
    await waitFor(() => expect(screen.queryByTestId("assistant-learned-line-2")).toBeNull());
    expect(screen.queryByTestId("assistant-line-done")).toBeNull();
  });

  // @covers FR-01.71
  it("a fold's 412 that carries the current lines shows them without another list call", async () => {
    list.mockResolvedValue(view([line(1), line(2)]));
    fold.mockRejectedValue(new ApiError("conflict", 412, { error: "conflict", current: { lines: [line(1), line(2), line(3)], unfolded: 3, listHash: "fedcba9876543210" } }));
    renderLearned();
    await screen.findByText("2 awaiting review");
    fireEvent.click(screen.getByTestId("assistant-fold"));
    expect(await screen.findByText("3 awaiting review")).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });
});

describe("the words of a line and the error texts", () => {
  // @covers FR-01.71
  it("takes the words between the date (and tags) and the pointer, and nothing from a line that is not a learnings line", () => {
    expect(learningLineWords("- 2026-11-01: a thing → task-1")).toBe("a thing");
    expect(learningLineWords("- 2026-11-01 [importance=4 pinned source=operator]: a → b → task-1")).toBe("a → b");
    expect(learningLineWords("- no date")).toBeNull();
    expect(learningLineWords("- 2026-11-01: no pointer")).toBeNull();
    // Boundary probes (WU 14C confidence calibration): non-ASCII, an inline arrow in the words, a stray carriage return, an empty value, a BOM.
    expect(learningLineWords("- 2026-11-01: Kunden m\u00f6gen K\u00fcrze \u2192 task-1")).toBe("Kunden m\u00f6gen K\u00fcrze");
    expect(learningLineWords("- 2026-11-01 [a b]: x \u2192 y \u2192 task-1")).toBe("x \u2192 y");
    expect(learningLineWords("- 2026-11-01: words \u2192 task-1\r")).toBeNull();
    expect(learningLineWords("- 2026-11-01:  \u2192 task-1")).toBeNull();
    expect(learningLineWords("\ufeff- 2026-11-01: words \u2192 task-1")).toBeNull();
  });

  // @covers FR-01.71
  it("names a conflict per verb and leaves the CLI's text out", () => {
    const conflict = new ApiError("conflict", 412, { error: "conflict", message: "C:/leads/x" });
    expect(foldErrorText(conflict, "save")).toMatch(/nothing was saved/);
    expect(foldErrorText(conflict, "remove")).toMatch(/nothing was removed/);
    expect(foldErrorText(conflict)).toMatch(/before the review could be recorded/);
    expect(foldErrorText(new ApiError("leadwright_transport_failed", 502, {}), "remove")).toBe("Couldn't remove: Leadwright did not answer");
    // A failed write that may have landed never reads as "nothing happened".
    expect(foldErrorText(new ApiError("leadwright_failed", 502, { applied: true, outcomeUnknown: false }), "save")).toMatch(/saved it but could not record it/);
    expect(foldErrorText(new ApiError("leadwright_transport_failed", 502, { outcomeUnknown: true }), "remove")).toMatch(/not known whether that was removed/);
    expect(foldErrorText(conflict, "save")).not.toContain("C:/");
  });

  // @covers FR-01.71
  it("falls back to the read-only file, with Edit and Remove gone, when the list cannot be read", async () => {
    list.mockRejectedValue(new ApiError("leadwright_not_configured", 503, { error: "leadwright_not_configured" }));
    raw.mockResolvedValue("- A post says what you gain.\n");
    renderLearned();
    expect(await screen.findByTestId("assistant-learned-list-error")).toBeTruthy();
    expect(screen.queryByTestId("assistant-learned-edit-1")).toBeNull();
    expect(screen.queryByTestId("assistant-learned-remove-1")).toBeNull();
  });
});


// @covers FR-01.71
it("keeps incorporated learning history visible and returns it to the active list after a restore", async () => {
  list.mockResolvedValue(view([line(1,{folded:true,archivedBy:"reviewer-v2"}),line(2)]));
  const {qc}=renderLearned();
  await screen.findByTestId("assistant-learned-line-2");
  expect(screen.queryByTestId("assistant-learned-line-1")).toBeNull();
  fireEvent.click(screen.getByText("Archive (1)"));
  expect(screen.getByText("thing 1")).toBeVisible();
  expect(screen.getByText("Already in your active skill.")).toBeVisible();
  list.mockResolvedValue(view([line(1),line(2)]));
  await qc.invalidateQueries({queryKey:learningKeys.all("planner")});
  await screen.findByTestId("assistant-learned-line-1");
  expect(screen.queryByTestId("assistant-learned-archive")).toBeNull();
});

// @covers FR-01.71
it("keeps the archive collapsed, hides empty review actions, and retains the original evidence", async () => {
  const archived = line(1, {folded:true, archivedBy:"reviewer-v2"});
  list.mockResolvedValue(view([archived]));
  renderLearned();
  const archive = await screen.findByTestId("assistant-learned-archive");
  expect(archive).not.toHaveAttribute("open");
  expect(screen.queryByTestId("assistant-learned-list")).toBeNull();
  expect(screen.queryByTestId("assistant-fold")).toBeNull();
  expect(screen.getByTestId("assistant-learned-current-empty")).toBeVisible();
  expect(screen.getByText("thing 1")).not.toBeVisible();
  fireEvent.click(screen.getByText("Archive (1)"));
  expect(screen.getByText("thing 1")).toBeVisible();
  expect(screen.getByText(archived.text)).not.toBeVisible();
  fireEvent.click(screen.getByText("Source details"));
  expect(screen.getByText(archived.text)).toBeVisible();
});
