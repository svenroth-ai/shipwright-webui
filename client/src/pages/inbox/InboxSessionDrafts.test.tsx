import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InboxSessionDrafts, useSessionDrafts } from "./InboxSessionDrafts";

function Inbox() {
  return <InboxSessionDrafts query={useSessionDrafts(true)} />;
}

function fixture(failQueue = false) {
  const id = "12345678-1234-4123-8123-123456789abc";
  const entry = {
    id, revision: 1, assistant: "observer", approved: true, delivery: "unsent",
    text: "Check the date.", quote: "The release moved to Friday.", provenance: "work-outcome",
    destination: { client: "codex", sessionId: id, project: "C:/Demo/Launch", expiresAt: "2099-01-01T00:00:00Z" },
    pickupExpiresAt: "2099-01-01T00:00:00Z",
  };
  const writes: unknown[] = [];
  let dismissed = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/pending")) return Response.json({ proposals: dismissed ? [] : [entry], supported: true });
    if (!url.endsWith("/" + id + "/review") || init?.method !== "POST") throw Error("Unexpected destination");
    const request = JSON.parse(String(init.body));
    writes.push(request);
    if (failQueue && request.action === "queue") return Response.json({ error: "review_unconfirmed" }, { status: 502 });
    if (request.action === "edit") { entry.text = request.text; entry.approved = false; }
    if (request.action === "approve") entry.approved = true;
    if (request.action === "queue") entry.delivery = "queued";
    if (request.action === "reject") dismissed = true;
    entry.revision++;
    return Response.json({ saved: true });
  }));
  render(<QueryClientProvider client={new QueryClient()}><Inbox /></QueryClientProvider>);
  return writes;
}

afterEach(() => vi.unstubAllGlobals());
const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

// @covers FR-01.85
it("edits the current revision, renews approval and cancels before pickup", async () => {
  const writes = fixture();
  await click("Review messages");
  expect(await screen.findByText("What the agent reported")).toBeVisible();
  await click("Edit");
  expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await click("Cancel");
  expect(writes).toEqual([]);
  await click("Edit");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Check Friday." } });
  await click("Save draft");
  await click("Approve draft");
  await click("Queue message");
  await screen.findByText(/Queued · Not sent/);
  expect(screen.queryByRole("button", { name: "Queue message" })).toBeNull();
  await click("Cancel message");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(writes).toEqual([
    { action: "edit", revision: 1, text: "Check Friday." },
    { action: "approve", revision: 2 },
    { action: "queue", revision: 3 },
    { action: "reject", revision: 4 },
  ]);
});

// @covers FR-01.85
it("requires a fresh read after an uncertain queue response without repeating the write", async () => {
  const writes = fixture(true);
  await click("Review messages");
  await click("Queue message");
  await screen.findByText(/Could not confirm the queue/);
  expect(screen.getByRole("button", { name: "Queue message" })).toBeDisabled();
  await click("Reload");
  await waitFor(() => expect(screen.getByRole("button", { name: "Queue message" })).toBeEnabled());
  expect(writes).toEqual([{ action: "queue", revision: 1 }]);
});
