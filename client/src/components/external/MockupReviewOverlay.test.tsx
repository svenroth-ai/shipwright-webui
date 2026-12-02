/*
 * MockupReviewOverlay.test.tsx — the security-critical postMessage handler:
 * a feedback message is written ONLY when origin AND source validate
 * (plan review R7). Since assistant-sessions WU 14D the viewer runs in an
 * opaque origin (no allow-same-origin, server CSP sandbox), so its messages
 * arrive with origin "null" and only this iframe's window counts. The full
 * happy path (real iframe → bridge → write) is covered by E2E flow 100; this
 * pins the rejection branches jsdom can exercise.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

import { MockupReviewOverlay } from "./MockupReviewOverlay";
import { DESIGN_FEEDBACK_MESSAGE_TYPE } from "../../lib/designReviewApi";

const writeDesignFeedback = vi.fn();

vi.mock("../../lib/designReviewApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/designReviewApi")>();
  return {
    ...actual,
    writeDesignFeedback: (...args: unknown[]) => writeDesignFeedback(...args),
  };
});

function renderOverlay() {
  render(
    <MockupReviewOverlay open onOpenChange={() => {}} projectId="p1" />,
  );
  return screen.getByTestId("mockup-review-iframe") as HTMLIFrameElement;
}

function feedbackEvent(source: Window | null, origin: string, markdown = "# Design Feedback — Round 1"): MessageEvent {
  return new MessageEvent("message", {
    data: { type: DESIGN_FEEDBACK_MESSAGE_TYPE, markdown },
    origin,
    source,
  });
}

beforeEach(() => {
  writeDesignFeedback.mockReset();
  writeDesignFeedback.mockResolvedValue({ written: true, round: 1, path: "x" });
});
afterEach(cleanup);

describe("MockupReviewOverlay postMessage validation", () => {
  // @covers FR-01.45
  it("frames the viewer without allow-same-origin, so its script never runs on the WebUI's origin (WU 14D)", () => {
    const iframe = renderOverlay();
    const sandbox = iframe.getAttribute("sandbox") ?? "";
    expect(sandbox.split(/\s+/)).toContain("allow-scripts");
    expect(sandbox).not.toContain("allow-same-origin");
  });

  // @covers FR-01.45
  it("a message from the sandboxed iframe writes NOTHING by itself: the viewer is agent script and could post it unasked (WU 14D)", async () => {
    const iframe = renderOverlay();
    window.dispatchEvent(feedbackEvent(iframe.contentWindow, "null"));
    await waitFor(() => expect(screen.getByTestId("mockup-review-pending")).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 20));
    expect(writeDesignFeedback).not.toHaveBeenCalled();
    expect(screen.queryByTestId("mockup-review-saved")).toBeNull();
  });

  // @covers FR-01.45
  it("writes + shows 'Saved — Round N' only after the operator clicks Save in the host's own bar", async () => {
    const iframe = renderOverlay();
    window.dispatchEvent(feedbackEvent(iframe.contentWindow, "null"));
    fireEvent.click(await screen.findByTestId("mockup-review-save"));
    await waitFor(() => expect(writeDesignFeedback).toHaveBeenCalledTimes(1));
    expect(writeDesignFeedback).toHaveBeenCalledWith("p1", expect.stringContaining("# Design Feedback"));
    await waitFor(() =>
      expect(screen.getByTestId("mockup-review-saved")).toHaveTextContent(/Round 1/),
    );
  });

  // @covers FR-01.45
  it("shows the received feedback in the host's own preview, and Save writes exactly that text", async () => {
    const iframe = renderOverlay();
    window.dispatchEvent(feedbackEvent(iframe.contentWindow, "null", "# Design Feedback — Round 1\n\n### #1 Dashboard -- CHANGES"));
    const preview = await screen.findByTestId("mockup-review-preview");
    expect(preview).toHaveTextContent("### #1 Dashboard -- CHANGES");
    fireEvent.click(screen.getByTestId("mockup-review-save"));
    await waitFor(() => expect(writeDesignFeedback).toHaveBeenCalledTimes(1));
    expect(writeDesignFeedback).toHaveBeenCalledWith("p1", "# Design Feedback — Round 1\n\n### #1 Dashboard -- CHANGES");
  });

  // @covers FR-01.45
  it("a second post while feedback is pending does not replace it: Save writes the text the operator saw", async () => {
    const iframe = renderOverlay();
    window.dispatchEvent(feedbackEvent(iframe.contentWindow, "null", "# Design Feedback — Round 1\n\n### #1 Dashboard -- CHANGES"));
    await screen.findByTestId("mockup-review-preview");
    window.dispatchEvent(feedbackEvent(iframe.contentWindow, "null", "# Design Feedback — Round 1\n\n### #1 Dashboard -- APPROVED"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("mockup-review-preview")).toHaveTextContent("CHANGES");
    expect(screen.getByTestId("mockup-review-preview")).not.toHaveTextContent("APPROVED");
    fireEvent.click(screen.getByTestId("mockup-review-save"));
    await waitFor(() => expect(writeDesignFeedback).toHaveBeenCalledTimes(1));
    expect(writeDesignFeedback).toHaveBeenCalledWith("p1", expect.stringContaining("CHANGES"));
  });

  // @covers FR-01.45
  it("Discard drops the received feedback and writes nothing", async () => {
    const iframe = renderOverlay();
    window.dispatchEvent(feedbackEvent(iframe.contentWindow, "null"));
    fireEvent.click(await screen.findByTestId("mockup-review-discard"));
    await waitFor(() => expect(screen.queryByTestId("mockup-review-pending")).toBeNull());
    expect(writeDesignFeedback).not.toHaveBeenCalled();
  });

  // @covers FR-01.45
  it("IGNORES a message from a different origin, and one claiming the WebUI's own origin (the viewer never has it)", async () => {
    const iframe = renderOverlay();
    window.dispatchEvent(feedbackEvent(iframe.contentWindow, "https://evil.example"));
    window.dispatchEvent(feedbackEvent(iframe.contentWindow, window.location.origin));
    await new Promise((r) => setTimeout(r, 20));
    expect(writeDesignFeedback).not.toHaveBeenCalled();
    expect(screen.queryByTestId("mockup-review-pending")).toBeNull();
  });

  // @covers FR-01.45
  it("IGNORES an opaque-origin message whose source is NOT the hosted iframe", async () => {
    renderOverlay();
    window.dispatchEvent(feedbackEvent(window, "null"));
    await new Promise((r) => setTimeout(r, 20));
    expect(writeDesignFeedback).not.toHaveBeenCalled();
  });
});
