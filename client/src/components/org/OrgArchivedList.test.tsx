/*
 * OrgArchivedList.test.tsx — archived assistants and Restore (assistant-sessions
 * WU 14A, AS-18, brief 2a.13): "n archived assistants" opens the list;
 * Restore asks Leadwright's preview first; above watches a confirmation names
 * the stage and the subscribers before anything changes; every button that
 * makes the server run Leadwright shows a pending state.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OrgArchivedList, restoreErrorText } from "./OrgArchivedList";
import { fetchArchivedAssistants, fetchRestorePreview, restoreAssistant, type RestorePreviewView } from "../../lib/orgApi";
import { ApiError } from "../../lib/externalApi";

vi.mock("../../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/orgApi")>();
  return { ...actual, fetchArchivedAssistants: vi.fn(), fetchRestorePreview: vi.fn(), restoreAssistant: vi.fn() };
});

const list = vi.mocked(fetchArchivedAssistants);
const preview = vi.mocked(fetchRestorePreview);
const restore = vi.mocked(restoreAssistant);

const ARCHIVED = [
  { id: "planner", name: "Content planner", stage: "acts" as const, rev: 7 },
  { id: "reader", name: "Reader", stage: "watches" as const, rev: 2 },
];

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderList() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  render(
    <QueryClientProvider client={qc}>
      <div className="org-page">
        <OrgArchivedList />
      </div>
    </QueryClientProvider>,
  );
  return { invalidate };
}

function row(id: string): HTMLElement {
  const found = screen.getAllByTestId("org-archived-row").find((r) => r.getAttribute("data-assistant") === id);
  if (!found) throw new Error(`no row ${id}`);
  return found;
}

async function openList() {
  fireEvent.click(await screen.findByTestId("org-archived-link"));
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("OrgArchivedList (WU 14A, AS-18)", () => {
  // @covers FR-01.71
  it("names how many assistants are archived and lists them behind that link", async () => {
    list.mockResolvedValue({ archived: ARCHIVED });
    renderList();
    const link = await screen.findByTestId("org-archived-link");
    expect(link).toHaveTextContent("2 archived assistants");
    expect(link).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("org-archived-list")).toBeNull();
    fireEvent.click(link);
    expect(screen.getAllByTestId("org-archived-row")).toHaveLength(2);
    expect(row("planner")).toHaveTextContent("Content planner");
    expect(row("planner")).toHaveTextContent("acts");
  });

  // @covers FR-01.71
  it("shows nothing when no assistant is archived", async () => {
    list.mockResolvedValue({ archived: [] });
    renderList();
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(screen.queryByTestId("org-archived")).toBeNull();
  });

  // @covers FR-01.71
  it("above watches: shows the stage and the subscribers before anything changes, and restores only on confirm", async () => {
    list.mockResolvedValue({ archived: ARCHIVED });
    const pendingPreview = deferred<RestorePreviewView>();
    preview.mockReturnValue(pendingPreview.promise);
    const pendingRestore = deferred<{ id: string; status: "inactive"; stage: "acts" }>();
    restore.mockReturnValue(pendingRestore.promise);
    const { invalidate } = renderList();
    await openList();

    fireEvent.click(within(row("planner")).getByTestId("org-archived-restore"));
    // Pending while Leadwright previews; every Restore is disabled meanwhile.
    expect(within(row("planner")).getByTestId("org-archived-restore")).toHaveTextContent("Checking…");
    expect(within(row("reader")).getByTestId("org-archived-restore")).toBeDisabled();
    await act(async () => pendingPreview.resolve({ id: "planner", rev: 9, stage: "acts", subscribers: [{ id: "writer", name: "Content writer" }, { id: "pub", name: "Publisher" }] }));

    const dialog = await screen.findByTestId("org-restore-confirm");
    expect(within(dialog).getByTestId("org-restore-confirm-stage")).toHaveTextContent("acts");
    expect(within(dialog).getByTestId("org-restore-confirm-subscribers")).toHaveTextContent("Content writer and Publisher");
    expect(restore).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByTestId("org-restore-confirm-button"));
    // The rev Leadwright previewed, not the older one of the list: 412 means "changed since the confirmation".
    expect(restore).toHaveBeenCalledWith("planner", 9);
    expect(within(dialog).getByTestId("org-restore-confirm-button")).toHaveTextContent("Restoring…");
    expect(within(dialog).getByTestId("org-restore-confirm-button")).toBeDisabled();
    list.mockResolvedValue({ archived: [ARCHIVED[1]] });
    await act(async () => pendingRestore.resolve({ id: "planner", status: "inactive", stage: "acts" }));

    expect(await screen.findByTestId("org-archived-restored")).toHaveTextContent("Content planner is back on the chart, inactive");
    expect(screen.queryByTestId("org-restore-confirm")).toBeNull();
    const keys = invalidate.mock.calls.map(([arg]) => JSON.stringify((arg as { queryKey: unknown }).queryKey));
    expect(keys).toEqual(expect.arrayContaining(['["org","archived"]', '["org","chart"]', '["org","leads-roster"]']));
  });

  // @covers FR-01.71
  it("Cancel in the confirmation changes nothing", async () => {
    list.mockResolvedValue({ archived: ARCHIVED });
    preview.mockResolvedValue({ id: "planner", rev: 7, stage: "proposes", subscribers: [] });
    renderList();
    await openList();
    fireEvent.click(within(row("planner")).getByTestId("org-archived-restore"));
    const dialog = await screen.findByTestId("org-restore-confirm");
    expect(within(dialog).getByTestId("org-restore-confirm-subscribers")).toHaveTextContent("No assistant wakes on its output.");
    fireEvent.click(within(dialog).getByTestId("org-restore-cancel"));
    expect(screen.queryByTestId("org-restore-confirm")).toBeNull();
    expect(restore).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("a watches assistant is restored right after the preview, with no confirmation", async () => {
    list.mockResolvedValue({ archived: ARCHIVED });
    preview.mockResolvedValue({ id: "reader", rev: 2, stage: "watches", subscribers: [] });
    restore.mockResolvedValue({ id: "reader", status: "inactive", stage: "watches" });
    renderList();
    await openList();
    fireEvent.click(within(row("reader")).getByTestId("org-archived-restore"));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("reader", 2));
    expect(preview).toHaveBeenCalledWith("reader");
    expect(screen.queryByTestId("org-restore-confirm")).toBeNull();
  });

  // @covers FR-01.71
  it("says why a restore failed, in plain words, on that row", async () => {
    list.mockResolvedValue({ archived: ARCHIVED });
    preview.mockResolvedValue({ id: "reader", rev: 2, stage: "watches", subscribers: [] });
    restore.mockRejectedValue(new ApiError("conflict", 412, { error: "conflict" }));
    renderList();
    await openList();
    fireEvent.click(within(row("reader")).getByTestId("org-archived-restore"));
    expect(await within(row("reader")).findByTestId("org-archived-restore-error")).toHaveTextContent("it changed since this list was read");
  });

  // @covers FR-01.71
  it("leaves Restore to the server's guard: a refused preview is named on the row and nothing is restored", async () => {
    list.mockResolvedValue({ archived: ARCHIVED });
    preview.mockRejectedValue(new ApiError("cross_site_refused", 403, { error: "cross_site_refused" }));
    renderList();
    await openList();
    expect(within(row("planner")).getByTestId("org-archived-restore")).toBeEnabled();
    fireEvent.click(within(row("planner")).getByTestId("org-archived-restore"));
    expect(await within(row("planner")).findByTestId("org-archived-restore-error")).toHaveTextContent(/.+/);
    expect(restore).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("re-reads every view after a restore whose outcome is unknown", async () => {
    list.mockResolvedValue({ archived: ARCHIVED });
    preview.mockResolvedValue({ id: "reader", rev: 2, stage: "watches", subscribers: [] });
    restore.mockRejectedValue(new ApiError("leadwright_reply_invalid", 502, { error: "leadwright_reply_invalid", outcomeUnknown: true }));
    const { invalidate } = renderList();
    await openList();
    fireEvent.click(within(row("reader")).getByTestId("org-archived-restore"));
    await within(row("reader")).findByTestId("org-archived-restore-error");
    const keys = invalidate.mock.calls.map(([arg]) => JSON.stringify((arg as { queryKey: unknown }).queryKey));
    expect(keys).toEqual(expect.arrayContaining(['["org","archived"]', '["org","chart"]', '["org","leads-roster"]']));
  });

  // @covers FR-01.71
  it("maps the server's refusals to plain words", () => {
    expect(restoreErrorText(new ApiError("operator_route_refused", 403, { reason: "sec_fetch_site_not_same_origin" }))).toMatch(/another page/);
    expect(restoreErrorText(new ApiError("operator_route_refused", 403, { reason: "origin_missing" }))).toMatch(/trusted addresses/);
    expect(restoreErrorText(new ApiError("operator_route_refused", 403, {}))).toMatch(/its own page/);
    expect(restoreErrorText(new ApiError("leadwright_not_configured", 503, {}))).toMatch(/not configured/);
    expect(restoreErrorText(new ApiError("leadwright_busy", 429, {}))).toMatch(/busy/);
    expect(restoreErrorText(new ApiError("operator_secret_unavailable", 503, {}))).toMatch(/operator secret/);
  });

  // @covers FR-01.71
  it("says plainly when the archived list cannot be read", async () => {
    list.mockRejectedValue(new ApiError("leadwright_state_invalid", 502, {}));
    renderList();
    const error = await screen.findByTestId("org-archived-error");
    expect(error).toHaveTextContent("Couldn't read the archived assistants");
    expect(error).not.toHaveTextContent("leadwright_state_invalid");
  });

  // @covers FR-01.71
  it("a preview that raced a change reads as changed, try again", () => {
    expect(restoreErrorText(new ApiError("changed_meanwhile", 409, { retryable: true }))).toMatch(/changed since/);
  });

  // @covers FR-01.71
  it("shows nothing, not an error, when Leadwright's state file is gone (absent is not broken)", async () => {
    list.mockRejectedValue(new ApiError("leadwright_absent", 404, {}));
    renderList();
    await waitFor(() => expect(list).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId("org-archived-error")).toBeNull();
    expect(screen.queryByTestId("org-archived-link")).toBeNull();
  });
});
