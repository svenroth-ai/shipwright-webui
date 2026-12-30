/*
 * AssistantLearned.test.tsx — What it learned with review markers
 * (assistant-sessions WU 10, AS-16, decision 10): the lines with their folded
 * state, the fold of exactly the list the operator saw, the pending state
 * while Leadwright runs, the 412 when the list changed, and the read-only
 * fallback when Leadwright cannot list the lines.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantLearned, foldErrorText } from "./AssistantLearned";
import { fetchLearningList, foldLearnings, reconcileLearnings, learningKeys, type LearningListView, type LearningRecovery } from "../../../lib/learningsApi";
import { fetchLeadLearnings } from "../../../lib/orgApi";
import { ApiError } from "../../../lib/externalApi";
import { listAssistantChats } from "../../../lib/assistantChatApi";
vi.mock("../../../lib/assistantChatApi", async (importOriginal) => ({ ...await importOriginal<typeof import("../../../lib/assistantChatApi")>(), listAssistantChats: vi.fn() }));

vi.mock("../../../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/learningsApi")>();
  return { ...actual, fetchLearningList: vi.fn(), foldLearnings: vi.fn(), reconcileLearnings: vi.fn() };
});
vi.mock("../../../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/orgApi")>();
  return { ...actual, fetchLeadLearnings: vi.fn() };
});

const list = vi.mocked(fetchLearningList);
const fold = vi.mocked(foldLearnings);
const raw = vi.mocked(fetchLeadLearnings);

const HASH = "0123456789abcdef";

function view(folded: boolean, count = 5): LearningListView {
  return {
    lines: Array.from({ length: count }, (_, i) => ({ line: i + 1, text: `- 2026-11-0${i + 1}: thing ${i + 1} → task-${i + 1}`, hash: `${i + 1}`.repeat(16).slice(0, 16), folded, valid: true })),
    unfolded: folded ? 0 : count,
    listHash: folded ? "fedcba9876543210" : HASH,
    remind: !folded && count >= 5,
  };
}

function renderLearned(recoveryResult: Promise<LearningRecovery> = Promise.resolve({ promoted: 0, pending: 0, tooLong: 0 })) {
  vi.mocked(reconcileLearnings).mockReturnValue(recoveryResult);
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

describe("AssistantLearned — Mark as reviewed (WU 10)", () => {
  it("requires a fresh explicit approval for a changed product context", async () => {
    const contextId = "114560b1-32ab-4281-a921-123456789abc";
    const approval = { decisionId: "D1", learningDigest: "a".repeat(64), contextId, revision: 3 };
    const context = { contextId, name: "Synthetic product", revision: 3, brief: "", assistantIds: ["planner"], references: [] };
    list.mockResolvedValue(view(false, 0));
    vi.mocked(listAssistantChats).mockResolvedValue({ conversations: [], contexts: [context] });
    renderLearned(Promise.resolve({ promoted: 0, pending: 1, tooLong: 0, contextReviews: [{ ...approval, text: "Use a clear label." }] }));
    expect(await screen.findByText("Apply to the current version of Synthetic product?")).toBeVisible();
    expect(reconcileLearnings).toHaveBeenCalledTimes(1);
    vi.mocked(reconcileLearnings).mockResolvedValue({ promoted: 1, pending: 0, tooLong: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Confirm for this context" }));
    await waitFor(() => expect(reconcileLearnings).toHaveBeenLastCalledWith("planner", approval));
    await waitFor(() => expect(screen.queryByText("Review changed context")).toBeNull());
  });

  it("recovers missing confirmed records once on open and only offers another attempt if recovery fails", async () => {
    list.mockResolvedValueOnce(view(false, 0)).mockResolvedValue(view(false, 1));
    const rejected = Promise.reject(new Error("fixture unavailable"));
    // The mutation is asynchronous; keep this test's deliberate rejection handled until it reaches the hook.
    void rejected.catch(() => {});
    renderLearned(rejected);
    expect(await screen.findByRole("button", { name: "Retry recovery" })).toBeVisible();
    expect(reconcileLearnings).toHaveBeenCalledTimes(1);
    vi.mocked(reconcileLearnings).mockResolvedValue({ promoted: 1, pending: 0, tooLong: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Retry recovery" }));
    await screen.findByText("thing 1");
    expect(reconcileLearnings).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Retry recovery" })).toBeNull();
  });

  // @covers FR-01.71
  it("folds exactly the listed lines on the operator's click, says it is working meanwhile, and the list then reads folded", async () => {
    list.mockResolvedValueOnce(view(false)).mockResolvedValue(view(true));
    let finish: (v: LearningListView) => void = () => {};
    fold.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { invalidate } = renderLearned();

    expect(await screen.findByText("thing 1")).toBeVisible();
    expect(screen.getByText("- 2026-11-01: thing 1 → task-1")).not.toBeVisible();
    expect(screen.getByText("5 awaiting review")).toBeTruthy();
    expect(screen.queryByTestId("assistant-learned-folded-1")).toBeNull();
    // Nothing folds by itself.
    expect(fold).not.toHaveBeenCalled();
    expect(screen.getByText(/You can create a skill from confirmed learnings/)).toBeVisible();

    const button = screen.getByTestId("assistant-fold") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(button.textContent).toBe("Marking as reviewed…"));
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(fold).toHaveBeenCalledWith("planner", HASH);

    await act(async () => finish(view(true)));
    await waitFor(() => expect(screen.getByTestId("assistant-learned-folded-5")).toBeTruthy());
    expect(screen.getByTestId("assistant-learned-line-1").getAttribute("data-folded")).toBe("true");
    expect(screen.getByText("all reviewed")).toBeTruthy();
    expect(screen.getByTestId("assistant-fold-done").textContent).toContain("Marked 5 lines as reviewed");
    expect(screen.queryByTestId("assistant-fold")).toBeNull();
    // The reply IS the new list (WU 14C): only the file's own read and the Inbox's reminders are read again, so the
    // list is not spawned a second time after a success.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: learningKeys.all("planner"), exact: true });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: learningKeys.reminders });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: learningKeys.all("planner") });
    expect(fold).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("a list that changed since it was shown is read again and said, never folded unseen", async () => {
    let fresh: (v: LearningListView) => void = () => {};
    list.mockResolvedValueOnce(view(false)).mockReturnValueOnce(new Promise((resolve) => (fresh = resolve)));
    fold.mockRejectedValue(new ApiError("conflict", 412, { error: "conflict" }));
    renderLearned();
    await screen.findByText("5 awaiting review");
    fireEvent.click(screen.getByTestId("assistant-fold"));
    expect((await screen.findByTestId("assistant-fold-error")).textContent).toMatch(/changed before the review could be recorded/);
    // The old hash is still on screen while the list is read again: Fold stays off until it arrives.
    expect(screen.getByTestId("assistant-fold")).toBeDisabled();
    await act(async () => fresh(view(false, 6)));
    await waitFor(() => expect(screen.getByText("6 awaiting review")).toBeTruthy());
    expect((screen.getByTestId("assistant-fold") as HTMLButtonElement).disabled).toBe(false);
    expect(list).toHaveBeenCalledTimes(2);
  });

  // @covers FR-01.71
  it("after a 412 whose re-read fails, never offers the old hash: Fold stays off and the file is shown read-only", async () => {
    list.mockResolvedValueOnce(view(false)).mockRejectedValue(new ApiError("leadwright_transport_failed", 502, { error: "leadwright_transport_failed" }));
    fold.mockRejectedValue(new ApiError("conflict", 412, { error: "conflict" }));
    raw.mockResolvedValue("- A post says what you gain." + String.fromCharCode(10));
    renderLearned();
    await screen.findByText("5 awaiting review");
    fireEvent.click(screen.getByTestId("assistant-fold"));
    expect(await screen.findByTestId("assistant-learned-list-error")).toBeTruthy();
    expect(screen.queryByText("5 awaiting review")).toBeNull();
    expect(screen.queryByTestId("assistant-fold")).toBeNull();
    expect(fold).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("keeps Fold off when nothing is left to fold, and says when there is nothing learned", async () => {
    list.mockResolvedValue(view(true, 3));
    renderLearned();
    expect(await screen.findByTestId("assistant-learned-folded-3")).toBeTruthy();
    expect(screen.queryByTestId("assistant-fold")).toBeNull();
  });

  // @covers FR-01.71
  it("shows the file read-only with Fold off, and why, when Leadwright cannot list the lines", async () => {
    list.mockRejectedValue(new ApiError("leadwright_not_configured", 503, { error: "leadwright_not_configured" }));
    raw.mockResolvedValue("- A post says what you gain.\n");
    renderLearned();
    expect((await screen.findByTestId("assistant-learned-list-error")).textContent).toMatch(/not configured/);
    expect(await screen.findByText("A post says what you gain.")).toBeTruthy();
    expect(screen.queryByTestId("assistant-fold")).toBeNull();
  });

  // @covers FR-01.71
  it("says when the file cannot be read either", async () => {
    list.mockRejectedValue(new ApiError("leadwright_not_configured", 503, { error: "leadwright_not_configured" }));
    raw.mockRejectedValue(new ApiError("symlink_forbidden", 403, { error: "symlink_forbidden" }));
    renderLearned();
    expect((await screen.findByTestId("assistant-learned-error")).textContent).toMatch(/could not be read either/);
    expect(screen.queryByTestId("assistant-learned-empty")).toBeNull();
  });

  // @covers FR-01.71
  it("names the guard, the secret and a busy file in plain words", () => {
    expect(foldErrorText(new ApiError("operator_route_refused", 403, {}))).toMatch(/trusted addresses/);
    expect(foldErrorText(new ApiError("operator_secret_unavailable", 503, {}))).toMatch(/operator secret/);
    expect(foldErrorText(new ApiError("busy", 409, {}))).toMatch(/busy/);
    expect(foldErrorText(new ApiError("leadwright_transport_failed", 502, {}))).toBe("Couldn't mark as reviewed: Leadwright did not answer");
  });
});
