/*
 * AssistantTrust.test.tsx — the "Trust its approvals" switch (assistant-
 * sessions WU 6, AS-15, decision 8): only for an assistant approver, the
 * operator's click only, a pending state while Leadwright runs, the warning
 * for fewer than 10 unchanged confirmations without a block, and plain words
 * for a refusal.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantTrust, trustErrorText } from "./AssistantTrust";
import { assistantKeys, type AssistantPageView } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { setApproverTrust, setRejectionTrust, type TrustView } from "../../../lib/itemsApi";

vi.mock("../../../lib/itemsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/itemsApi")>();
  return { ...actual, setApproverTrust: vi.fn(), setRejectionTrust: vi.fn() };
});

const setTrust = vi.mocked(setApproverTrust);

function view(over: Partial<AssistantPageView> = {}): AssistantPageView {
  return {
    id: "writer",
    rev: 2,
    name: "Content writer",
    skill: "content-writer",
    reportsTo: { id: "planner", name: "Content planner" },
    manages: [],
    stage: "acts",
    status: "active",
    wake: { schedule: "0 8 * * 1-5", event: null, from: null },
    output: "article",
    approver: { id: "planner", name: "Content planner" },
    trustsApprover: false,
    approvedInARow: null,
    readRoots: [],
    writeRoots: [],
    budgetUsd: null,
    finished: [],
    finishedError: null,
    finishedTotal: 0,
    ...over,
  };
}

const reply = (over: Partial<TrustView> = {}): TrustView => ({ id: "writer", approver: "planner", trusted: true, changed: true, confirmedUnchanged: 3, warning: null, ...over });

function renderTrust(v: AssistantPageView) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  render(
    <QueryClientProvider client={qc}>
      <AssistantTrust view={v} />
    </QueryClientProvider>,
  );
  return { invalidate };
}

afterEach(() => {
  vi.clearAllMocks();
});

it("asks before enabling direct rejection and leaves the approval switch alone", async () => { // @covers FR-01.71
  const rejectTrust = vi.mocked(setRejectionTrust);
  rejectTrust.mockResolvedValue(reply());
  renderTrust(view({ trustsRejections: false }));
  const rejection = screen.getByRole("switch", { name: "Trust Content planner's rejections" });
  expect(screen.getByText(/Older versions let the approver reject directly/)).toBeVisible();
  fireEvent.click(rejection);
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(rejectTrust).not.toHaveBeenCalled();
  fireEvent.click(rejection);
  fireEvent.click(await screen.findByRole("button", { name: "Allow direct rejections" }));
  await waitFor(() => expect(rejectTrust).toHaveBeenCalledWith("writer", "planner", true, 2));
  expect(setTrust).not.toHaveBeenCalled();
});

it("revokes direct rejection without toggling approval trust", async () => { // @covers FR-01.71
  const rejectTrust = vi.mocked(setRejectionTrust);
  rejectTrust.mockResolvedValue(reply({ trusted: false }));
  renderTrust(view({ trustsRejections: true, trustsApprover: true }));
  fireEvent.click(screen.getByRole("switch", { name: "Trust Content planner's rejections" }));
  await waitFor(() => expect(rejectTrust).toHaveBeenCalledWith("writer", "planner", false, 2));
  expect(screen.getByTestId("assistant-trust-switch")).toHaveAttribute("aria-checked", "true");
});

describe("AssistantTrust — Trust its approvals (WU 6)", () => {
  // @covers FR-01.71
  it("is not shown when the operator approves, or the assistant only watches", () => {
    renderTrust(view({ approver: null }));
    expect(screen.queryByTestId("assistant-trust")).toBeNull();
  });

  // @covers FR-01.71
  it("is not shown for a watching assistant", () => {
    renderTrust(view({ stage: "watches" }));
    expect(screen.queryByTestId("assistant-trust")).toBeNull();
  });

  // @covers FR-01.71
  it("switching on calls the route once for that approver, says it is working meanwhile, then reads the page again", async () => {
    let finish: (v: TrustView) => void = () => {};
    setTrust.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { invalidate } = renderTrust(view());
    const sw = screen.getByTestId("assistant-trust-switch") as HTMLButtonElement;
    expect(sw.getAttribute("role")).toBe("switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sw.textContent).toContain("Trust Content planner's approvals");
    expect(setTrust).not.toHaveBeenCalled(); // nothing switches by itself

    fireEvent.click(sw);
    await waitFor(() => expect(sw.disabled).toBe(true));
    expect(sw.textContent).toContain("Switching on…");
    expect(sw.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(sw); // a second click while it runs does nothing
    expect(setTrust).toHaveBeenCalledTimes(1);
    expect(setTrust).toHaveBeenCalledWith("writer", "planner", true);

    await act(async () => finish(reply()));
    await waitFor(() => expect(sw.disabled).toBe(false));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: assistantKeys.page("writer") });
    expect(screen.queryByTestId("assistant-trust-warning")).toBeNull();
    expect(screen.queryByTestId("assistant-trust-error")).toBeNull();
  });

  // @covers FR-01.71
  it("with fewer than 10 unchanged confirmations it still succeeds and shows Leadwright's warning", async () => {
    const warning = "only 3 approval(s) by 'planner' of 'writer' were confirmed unchanged (fewer than 10); trust is on anyway";
    setTrust.mockResolvedValue(reply({ warning }));
    renderTrust(view());
    fireEvent.click(screen.getByTestId("assistant-trust-switch"));
    const note = await screen.findByTestId("assistant-trust-warning");
    expect(note.textContent).toBe(warning);
    expect(screen.queryByTestId("assistant-trust-error")).toBeNull();
  });

  // @covers FR-01.71
  it("when trust is on, the switch reads on and a click switches it off", async () => {
    setTrust.mockResolvedValue(reply({ trusted: false }));
    renderTrust(view({ trustsApprover: true }));
    const sw = screen.getByTestId("assistant-trust-switch");
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("assistant-trust").textContent).toContain("While it acts, its approvals count without your confirm.");
    fireEvent.click(sw);
    await waitFor(() => expect(setTrust).toHaveBeenCalledWith("writer", "planner", false));
  });

  // @covers FR-01.71
  it("a refusal is said in plain words and the switch is usable again", async () => {
    setTrust.mockRejectedValue(new ApiError("operator_route_refused", 403, { error: "operator_route_refused" }));
    renderTrust(view());
    const sw = screen.getByTestId("assistant-trust-switch") as HTMLButtonElement;
    fireEvent.click(sw);
    const err = await screen.findByTestId("assistant-trust-error");
    expect(err.textContent).toContain("refused this change from this address");
    await waitFor(() => expect(sw.disabled).toBe(false));
  });

  // @covers FR-01.71
  it("maps the refusals the route can answer", () => {
    expect(trustErrorText(new ApiError("operator_secret_unavailable", 503, {}))).toContain("operator secret");
    expect(trustErrorText(new ApiError("validation", 422, { message: "the approver of 'writer' is 'planner', not 'boss'" }))).toBe("the approver of 'writer' is 'planner', not 'boss'");
    expect(trustErrorText(new ApiError("leadwright_transport_failed", 502, {}))).toContain("Leadwright did not answer");
    // Operator decision 2026-12-02: trust set over plain http (no Sec-Fetch-Site) is refused; say why and what works.
    expect(trustErrorText(new ApiError("operator_route_refused", 403, { error: "operator_route_refused", reason: "sec_fetch_site_missing" }))).toMatch(/needs a secure connection.*https/);
  });
});
