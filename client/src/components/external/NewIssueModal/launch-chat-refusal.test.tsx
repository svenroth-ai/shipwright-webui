/*
 * The new-task dialog names a chat refusal in words (launchErrorText), never as the raw HTTP body (FR-01.86, review round 2).
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, fireEvent, act, cleanup } from "@testing-library/react";

import { TASK_ACTION, makeFetchMock, renderModal } from "./__testFixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("new-task dialog launch refusal", () => {
  // @covers FR-01.86
  it("shows the untrusted-folder refusal in words, not as the raw HTTP body", async () => {
    globalThis.fetch = makeFetchMock({
      launchRefusal: { status: 409, body: '{"error":"folder_not_trusted"}' },
    }) as unknown as typeof fetch;
    renderModal({ action: TASK_ACTION, onToast: () => {} });
    await act(async () => {
      fireEvent.change(screen.getByTestId("new-issue-title-input"), { target: { value: "Launch me" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("new-issue-launch-btn"));
    });
    const shown = await screen.findByTestId("new-issue-error");
    expect(shown).toHaveTextContent("trust");
    expect(shown).not.toHaveTextContent("HTTP 409");
  });
});
