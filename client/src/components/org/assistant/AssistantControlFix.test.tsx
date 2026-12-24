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

import { NetworkError, postSkillCheckTask } from "../../../lib/assistantWizardApi";
import { ApiError } from "../../../lib/externalApi";
import { CheckTaskButton, resetCheckTaskMemory } from "./AssistantControlFix";

const post = vi.mocked(postSkillCheckTask);

function renderBoth() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CheckTaskButton assistantId="writer" control label="Fix" testId="fix" />
      <CheckTaskButton assistantId="writer" control={false} label="Run the model step" testId="model" />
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
      resolve({ taskId: "t-1", snapshotDirectory: "C:/fixtures/private/files" } as Awaited<ReturnType<typeof postSkillCheckTask>>);
    });
    expect(await screen.findByTestId("fix-created")).toHaveTextContent("C:/fixtures/private/files");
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

describe("CheckTaskButton (WU 14C, from the WU 9B re-review)", () => {
  beforeEach(() => {
    resetCheckTaskMemory();
    post.mockReset();
  });
  afterEach(() => resetCheckTaskMemory());

  // @covers FR-01.73
  it("keeps the outcome on the assistant's key when the page re-renders with other props mid-flight", async () => {
    let resolve!: (v: Awaited<ReturnType<typeof postSkillCheckTask>>) => void;
    post.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const view = (control: boolean) => (
      <QueryClientProvider client={qc}>
        <CheckTaskButton assistantId="writer" control={control} label="Fix" testId="fix" />
        <CheckTaskButton assistantId="writer" control={false} label="Run the model step" testId="model" />
      </QueryClientProvider>
    );
    const { rerender } = render(view(true));
    fireEvent.click(screen.getByTestId("fix"));
    rerender(view(false));
    await act(async () => {
      resolve({ taskId: "t-1", snapshotDirectory: "C:/fixtures/private/files" } as Awaited<ReturnType<typeof postSkillCheckTask>>);
    });
    expect(await screen.findByTestId("model-created")).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.73
  it("hides its own earlier error while the other button's create is pending", async () => {
    post.mockRejectedValueOnce(new ApiError("leadwright_not_configured", 503, { error: "leadwright_not_configured" }));
    renderBoth();
    fireEvent.click(screen.getByTestId("fix"));
    expect(await screen.findByTestId("fix-error")).toBeInTheDocument();
    post.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByTestId("model"));
    expect(screen.getByTestId("fix")).toBeDisabled();
    expect(screen.queryByTestId("fix-error")).toBeNull();
  });

  // @covers FR-01.73
  it("a request that never reached the server (outcome unknown) keeps both buttons disabled and says so", async () => {
    post.mockRejectedValueOnce(new NetworkError());
    renderBoth();
    fireEvent.click(screen.getByTestId("fix"));
    expect(await screen.findByTestId("fix-error")).toBeInTheDocument();
    expect(screen.getByTestId("fix")).toBeDisabled();
    expect(screen.getByTestId("model")).toBeDisabled();
    expect(screen.getByTestId("model-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("model"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.73
  it("a gateway's non-JSON 502 is an unknown outcome too, not 'nothing written'", async () => {
    post.mockRejectedValueOnce(new ApiError("HTTP 502", 502, { error: "HTTP 502" }));
    renderBoth();
    fireEvent.click(screen.getByTestId("fix"));
    expect(await screen.findByTestId("fix-error")).toBeInTheDocument();
    expect(screen.getByTestId("model")).toBeDisabled();
  });
});
