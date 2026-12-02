/**
 * CheckTaskButton in flight (WU 9B 3f-bis doubt review, medium): the control
 * Fix and the skill dialog's model step are two buttons for the same
 * skill-check task. While one create is in flight the other must not send a
 * second one, because Leadwright does not refuse a second open task.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../../../lib/assistantWizardApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/assistantWizardApi")>();
  return { ...actual, postSkillCheckTask: vi.fn() };
});

import { postSkillCheckTask } from "../../../lib/assistantWizardApi";
import { CheckTaskButton, resetCheckTaskMemory } from "./AssistantControlFix";

const post = vi.mocked(postSkillCheckTask);

function renderBoth() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CheckTaskButton assistantId="writer" skill="blog" control label="Fix" testId="fix" />
      <CheckTaskButton assistantId="writer" skill="blog" control={false} label="Run the model step" testId="model" />
    </QueryClientProvider>,
  );
}

describe("CheckTaskButton: one skill-check task per assistant and skill, in flight too", () => {
  beforeEach(() => {
    resetCheckTaskMemory();
    post.mockReset();
  });
  afterEach(() => resetCheckTaskMemory());

  it("disables the other button while the first create is in flight, then both show the created task", async () => {
    let resolve!: (v: Awaited<ReturnType<typeof postSkillCheckTask>>) => void;
    post.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    renderBoth();

    fireEvent.click(screen.getByTestId("fix"));
    expect(screen.getByTestId("model")).toBeDisabled();
    fireEvent.click(screen.getByTestId("model"));
    // The mutation function runs a microtask later; let it, then count.
    await act(async () => {
      await Promise.resolve();
    });
    expect(post).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve({ taskId: "t-1" } as Awaited<ReturnType<typeof postSkillCheckTask>>);
    });
    expect(await screen.findByTestId("fix-created")).toBeInTheDocument();
    expect(screen.getByTestId("model-created")).toBeInTheDocument();
  });

  it("re-enables both buttons when the create failed with nothing written", async () => {
    let reject!: (e: unknown) => void;
    post.mockReturnValueOnce(new Promise((_, r) => { reject = r; }));
    renderBoth();

    fireEvent.click(screen.getByTestId("fix"));
    expect(screen.getByTestId("model")).toBeDisabled();
    await act(async () => {
      reject(new Error("refused"));
    });
    expect(screen.getByTestId("model")).not.toBeDisabled();
    expect(screen.getByTestId("fix")).not.toBeDisabled();
  });
});
