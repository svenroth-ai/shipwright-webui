import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AssistantItemView } from "../../lib/itemsApi";
import { OutputVersionStatus, useOutputVersion } from "./OutputVersionStatus";

const checksum = "a".repeat(64);
const item: AssistantItemView = {
  itemId: "item",
  kind: "output_approval",
  rev: 1,
  assistantId: "planner",
  assistantName: "Planner",
  at: "2026-12-28T10:00:00Z",
  reason: null,
  outputName: "Report",
  outputVersion: { kind: "file", sha256: checksum, bytes: 30 },
  sessionTaskId: null,
  messageText: null,
  messageToName: null,
  watcher: null,
  work: null,
  decidedBy: null,
  consentText: null,
};
function Host({ value }: { value: AssistantItemView }) {
  const check = useOutputVersion(value);
  return (
    <>
      <OutputVersionStatus item={value} verification={check} />
      <button disabled={check.approvalBlocked}>Approve</button>
    </>
  );
}
function mount(value = item) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Host value={value} />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// @covers FR-01.87
it("blocks during check and known drift, then enables only after a matching verified result", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ integrity: "changed", usable: false, sha256: checksum }))
    .mockResolvedValueOnce(Response.json({ integrity: "current", usable: false, sha256: "b".repeat(64) }))
    .mockResolvedValueOnce(Response.json({ integrity: "current", usable: false, sha256: checksum }));
  vi.stubGlobal("fetch", fetch);
  mount();
  expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
  await screen.findByText("The file changed. A new submission is needed.");
  fireEvent.click(screen.getByRole("button", { name: "Check version" }));
  await screen.findByText("The current content could not be verified.");
  expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Check version" }));
  await screen.findByText("The file matches the submitted version.");
  await waitFor(() => expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled());
});

// @covers FR-01.87
it("retains legacy decision controls without a version query and labels a verified reference honestly", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ integrity: "reference", usable: false, sha256: checksum }));
  vi.stubGlobal("fetch", fetch);
  mount({ ...item, outputVersion: undefined });
  expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
  expect(fetch).not.toHaveBeenCalled();
  cleanup();
  mount({ ...item, outputVersion: { kind: "reference", sha256: checksum, bytes: 30 } });
  await screen.findByText("Reference only. File contents are not verified.");
  expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
});
