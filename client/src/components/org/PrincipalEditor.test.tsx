import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PrincipalEditorButton } from "./PrincipalEditor";

const revision = "a".repeat(64);
const base = { revision, before: "We write clearly.\r\n", approved: "## Learnings approved by the operator\r\n", after: "## Details\r\n" };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function open(replies: Response[], afterSetup = false) {
  const fetcher = vi.fn(async () => replies.shift() ?? new Response(null, { status: 500 }));
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={new QueryClient()}><PrincipalEditorButton afterSetup={afterSetup} /></QueryClientProvider>);
  fireEvent.click(screen.getByTestId("org-principal-edit"));
  return fetcher;
}

// @covers FR-01.71
it("creates the optional profile only on save and sends no local path", async () => {
  const fetcher = open([Response.json({ revision: null, before: "", approved: "", after: "" }),
    Response.json({ ...base, before: "Keep notes short.", approved: "", after: "" })], true);
  expect(screen.getByTestId("org-principal-edit")).toHaveTextContent("Set up shared profile");
  const input = await screen.findByRole("textbox", { name: "Profile text" });
  expect(screen.getByRole("button", { name: "Create profile" })).toBeDisabled();
  fireEvent.change(input, { target: { value: "Keep notes short." } });
  fireEvent.click(screen.getByRole("button", { name: "Create profile" }));
  await waitFor(() => expect(screen.queryByTestId("org-principal-editor")).not.toBeInTheDocument());
  expect(screen.queryByTestId("org-principal-discard")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenLastCalledWith("/api/org/sharedprofile", expect.objectContaining({
    method: "POST", body: JSON.stringify({ revision: null, before: "Keep notes short.", after: "" }),
  }));
});

// @covers FR-01.71
it("shows approved learnings as read-only and keeps a concurrent edit draft", async () => {
  const fetcher = open([Response.json(base), Response.json({ error: "principal_conflict" }, { status: 412 }),
    Response.json({ ...base, revision: "b".repeat(64), before: "The latest text." })]);
  const input = await screen.findByRole("textbox", { name: "Profile text" });
  expect(screen.getByText("Approved learnings (read only)")).toBeVisible();
  fireEvent.change(input, { target: { value: "My draft.\n" } });
  fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your draft is still here.");
  expect(input).toHaveValue("My draft.\n");
  expect(fetcher).toHaveBeenLastCalledWith("/api/org/sharedprofile", expect.objectContaining({
    body: JSON.stringify({ revision, before: "My draft.\r\n", after: base.after }),
  }));
  fireEvent.click(screen.getByRole("button", { name: "Load current profile" }));
  const dialog = await screen.findByTestId("org-principal-discard");
  fireEvent.click(within(dialog).getByRole("button", { name: "Discard draft" }));
  expect(await screen.findByDisplayValue("The latest text.")).toBeVisible();
});
