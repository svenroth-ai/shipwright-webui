/*
 * Behaviour behind the shared touch elements (FR-01.38): the yes/no questions
 * on a touch screen, the preview start and the phone's plain Claude list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";
import { ConfirmEndSessionDialog } from "./ConfirmEndSessionDialog";
import { PreviewButton, runPreview } from "./PreviewButton";
import { PhoneCreateSheet } from "./PhoneCreateSheet";
import type { ExternalTask } from "../../lib/externalApi";
import type { Project } from "../../types";

vi.mock("../../hooks/useWidthClass", () => ({ useWidthClass: () => "compact", useInputMode: () => "touch" }));
const startPreview = vi.fn<() => Promise<{ url: string }>>();
vi.mock("../../lib/externalApi", async (orig) => ({
  ...(await orig<typeof import("../../lib/externalApi")>()),
  startPreview: () => startPreview(),
}));
const PLAIN = { id: "new-plain", label: "Plain session", kind: "external_launch", command_template: "p" };
vi.mock("../../hooks/useProjectActions", () => ({
  useProjectActions: () => ({ data: { actions: [PLAIN] }, isLoading: false }),
}));

const TASK = { taskId: "t1", title: "My task", state: "draft" } as unknown as ExternalTask;

// Braces matter: a returned mock would run again as the teardown.
beforeEach(() => {
  startPreview.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("yes/no questions on a touch screen", () => {
  // @covers FR-01.38
  it("asks before deleting, in the shared question, and keeps on Cancel", () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(<ConfirmDeleteDialog open task={TASK} onConfirm={onConfirm} onOpenChange={onOpenChange} />);
    const dialog = screen.getByTestId("confirm-delete-dialog");
    const textId = dialog.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(textId)?.textContent).toContain("will be removed from the board");
    fireEvent.click(screen.getByTestId("confirm-delete-cancel"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirm-delete-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.38
  it("names a task that never launched in plain words, never by its state id", () => {
    const waiting = { ...TASK, state: "awaiting_external_start" } as unknown as ExternalTask;
    render(<ConfirmDeleteDialog open task={waiting} onConfirm={vi.fn()} onOpenChange={vi.fn()} />);
    const dialog = screen.getByTestId("confirm-delete-dialog");
    const text = document.getElementById(dialog.getAttribute("aria-describedby") ?? "")?.textContent ?? "";
    expect(text).toContain("is currently awaiting launch.");
    expect(text).not.toContain("awaiting_external_start");
    expect(text).toContain("The CLI may");
  });

  // @covers FR-01.38
  it("ends a session only on confirm and lets no tap reach the card behind", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const card = vi.fn();
    render(
      <div onClick={card}>
        <ConfirmEndSessionDialog title="Work card" onConfirm={onConfirm} onCancel={onCancel} />
      </div>,
    );
    fireEvent.click(screen.getByTestId("confirm-end-session-cancel"));
    fireEvent.click(screen.getByTestId("confirm-end-session-confirm"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(card).not.toHaveBeenCalled();
  });
});

describe("preview start", () => {
  // @covers FR-01.38
  it("opens the started server in a new tab that cannot reach back", async () => {
    startPreview.mockResolvedValue({ url: "http://127.0.0.1:1/" });
    const tab = { opener: window } as unknown as Window;
    const open = vi.spyOn(window, "open").mockReturnValue(tab);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    await act(() => runPreview("p-open"));
    expect(open).toHaveBeenCalledWith("http://127.0.0.1:1/", "_blank");
    expect(tab.opener).toBeNull();
    expect(alert).not.toHaveBeenCalled();
  });

  // @covers FR-01.38
  it("shows the address when the browser blocks the new tab", async () => {
    startPreview.mockResolvedValue({ url: "http://127.0.0.1:1/" });
    vi.spyOn(window, "open").mockReturnValue(null);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    await act(() => runPreview("p-blocked"));
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("http://127.0.0.1:1/"));
  });

  // @covers FR-01.38
  it("stops showing 'starting' when the ready timeout has passed without an answer", () => {
    vi.useFakeTimers();
    startPreview.mockReturnValue(new Promise(() => {}));
    render(<PreviewButton projectId="p-stuck" enabled readyTimeoutSeconds={10} />);
    const button = screen.getByTestId("preview-button") as HTMLButtonElement;
    act(() => {
      fireEvent.click(button);
    });
    expect(button.disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(16_000);
    });
    expect(button.disabled).toBe(false);
    vi.useRealTimers();
  });

  // @covers FR-01.38
  it("lets the first start's late end leave a second start's flag alone", async () => {
    vi.useFakeTimers();
    let finishFirst: (v: { url: string }) => void = () => {};
    startPreview.mockReturnValueOnce(new Promise((r) => { finishFirst = r; }));
    startPreview.mockReturnValueOnce(new Promise(() => {}));
    vi.spyOn(window, "open").mockReturnValue({ opener: null } as unknown as Window);
    render(<PreviewButton projectId="p-token" enabled readyTimeoutSeconds={10} />);
    const button = screen.getByTestId("preview-button") as HTMLButtonElement;
    act(() => { fireEvent.click(button); });
    act(() => { vi.advanceTimersByTime(16_000); });
    expect(button.disabled).toBe(false);
    act(() => { fireEvent.click(button); });
    expect(button.disabled).toBe(true);
    await act(async () => { finishFirst({ url: "http://127.0.0.1:1/" }); });
    expect(button.disabled).toBe(true);
    vi.useRealTimers();
  });

  // @covers FR-01.38
  it("says why a start failed and can be tried again", async () => {
    startPreview.mockRejectedValue(new Error("no dev server"));
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<PreviewButton projectId="p-fail" enabled />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("preview-button"));
    });
    expect(alert).toHaveBeenCalledTimes(1);
    expect((screen.getByTestId("preview-button") as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("plain Claude from the all-projects plus", () => {
  // @covers FR-01.38
  it("starts plain Claude in the chosen project", async () => {
    const onSelect = vi.fn();
    const project: Project = { id: "p1", name: "Webui", path: "/p1", profile: "x", status: "active", lastActive: "2026-06-01", createdAt: "2026-01-01" };
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <PhoneCreateSheet scope="all" projects={[project]} onSelect={onSelect} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("create-menu-cascade-trigger"));
    fireEvent.click(screen.getByTestId("plain-cascade-trigger"));
    fireEvent.click(screen.getByTestId("create-menu-phone-back"));
    fireEvent.click(screen.getByTestId("plain-cascade-trigger"));
    fireEvent.click(screen.getByTestId("plain-cascade-project-p1"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(PLAIN, "p1"));
  });
});
