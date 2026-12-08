import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";

import { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";
import type { ExternalTask } from "../../lib/externalApi";

// Minimal stub — the dialog only reads task.title / task.state for copy.
const TASK = {
  taskId: "t1",
  title: "demo",
  state: "active",
} as unknown as ExternalTask;

describe("ConfirmDeleteDialog", () => {
  // @covers FR-01.38
  it("clamps width to the viewport and the safe area so the modal fits narrow screens", () => {
    // iterate-2026-06-14-tablet-responsive-view AC-5 (defensive; the clamp bites
    // below ~463px → primarily an iterate-2/phone safeguard).
    render(
      <ConfirmDeleteDialog
        open
        task={TASK}
        onOpenChange={() => {}}
        onConfirm={() => {}}
      />,
    );
    const content = document.querySelector('[role="dialog"]');
    expect(content).not.toBeNull();
    expect(content?.className).toContain("max-w-[min(95vw,var(--safe-w))]");
  });
});

describe("ConfirmDeleteDialog text", () => {
  const show = (state: ExternalTask["state"]) =>
    render(<ConfirmDeleteDialog open task={{ ...TASK, state }} onOpenChange={() => {}} onConfirm={() => {}} />);

  // @covers FR-01.38
  it.each(["draft", "done", "launch_failed", "jsonl_missing"] as const)("does not claim a running CLI for a %s task", (state) => {
    show(state);
    const text = document.querySelector('[role="dialog"]')?.textContent ?? "";
    expect(text).toContain("will be removed from the board");
    expect(text).not.toContain("may still be running");
    expect(text).toContain("Files on disk are not deleted");
  });

  // @covers FR-01.38
  it.each(["active", "idle", "awaiting_external_start"] as const)("warns about the running CLI for a %s task", (state) => {
    show(state);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("may still be running");
  });

  // @covers FR-01.38
  it.each<[string, Partial<ExternalTask>]>([
    ["a draft with an assistant session", { state: "draft", assistantWorkSession: "waiting_for_you" }],
    ["a launch_failed task with an open terminal", { state: "launch_failed", liveSession: true }],
  ])("warns for %s", (_label, over) => {
    render(<ConfirmDeleteDialog open task={{ ...TASK, ...over }} onOpenChange={() => {}} onConfirm={() => {}} />);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("may still be running");
  });
});
