import { changeMenuOrInput } from "../../test/changeMenuOrInput";
import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import type { ObservationSources } from "../../lib/assistantWizardApi";
import { HistoryLookupFallback, ObservationHistoryFields, type HistoryLookup } from "./ObservationHistoryFields";

const project = "C:/Synthetic/Studio";
const session = "12345678-1111-4111-8111-123456789def";
const claude = "12345678-1111-4111-8111-123456789abc";
const dates = { project, firstAt: "2020-01-01T12:00:00.000Z", lastAt: "2020-01-02T12:00:00.000Z", incomplete: true };
const fields = { projects: new Map([[project, "Studio"]]), scope: { assistant: "planner" } };

afterEach(() => vi.unstubAllGlobals());

function setup(initial: ObservationSources) {
  const change = vi.fn();
  const onPending = vi.fn();
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Form() {
    const [value, set] = useState(initial);
    return <ObservationHistoryFields {...fields} onPending={onPending} value={value} set={(next) => { change(next); set(next); }} />;
  }
  render(<QueryClientProvider client={cache}><Form /></QueryClientProvider>);
  fireEvent.click(screen.getByText("Older sessions and start times"));
  return { change, onPending };
}

function querySource(client: "claude" | "codex", id: string) {
  changeMenuOrInput(screen.getByLabelText("Client for exact lookup"), { target: { value: client } });
  changeMenuOrInput(screen.getByLabelText("Allowed project"), { target: { value: project } });
  changeMenuOrInput(screen.getByLabelText("Full session ID"), { target: { value: id } });
  fireEvent.click(screen.getByRole("button", { name: "Check this project" }));
}

// @covers FR-01.71
it("adds a permitted moved source, binds common and individual dates, and keeps other selections", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ status: "available", ...dates }));
  vi.stubGlobal("fetch", fetch);
  const { change } = setup({ claude: { mode: "sessions", sessions: [{ sessionId: claude, project }] }, codex: { mode: "none" } });
  querySource("codex", session);
  expect(await screen.findByText(/Only part of the available history/)).toBeVisible();
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ assistant: "planner", client: "codex", session, project });
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Add this session" }));
  const common = screen.getByRole("button", { name: "Start for selected sessions" });
  changeMenuOrInput(common, { target: { value: "date" } });
  const input = screen.getByLabelText(/Local date and time/);
  changeMenuOrInput(input, { target: { value: "2099-01-01T10:00" } });
  expect(screen.getByRole("button", { name: "Use for selected sessions" })).toBeDisabled();
  changeMenuOrInput(input, { target: { value: "2020-01-01T10:00" } });
  fireEvent.click(screen.getByRole("button", { name: "Use for selected sessions" }));
  fireEvent.click(screen.getByText("Individual start times and labels"));
  const row = screen.getAllByRole("listitem").find((element) => element.textContent?.includes("56789def"))!;
  fireEvent.click(within(row).getByText("Edit start and label"));
  changeMenuOrInput(within(row).getByLabelText("Session label (optional)"), { target: { value: "Handover " } });
  fireEvent.blur(within(row).getByLabelText("Session label (optional)"));
  changeMenuOrInput(within(row).getByLabelText("Start observing"), { target: { value: "all" } });
  fireEvent.click(within(row).getByRole("button", { name: "Use for this session" }));
  expect(change).toHaveBeenLastCalledWith({
    claude: { mode: "sessions", sessions: [{ sessionId: claude, project, history: { start: { kind: "date", at: expect.any(String) } } }] },
    codex: { mode: "sessions", sessions: [{ threadId: session, project, history: { start: { kind: "all" }, alias: "Handover" } }] },
  });
});

it("withholds unavailable results and never replaces a whole-project grant from exact lookup", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ status: "unsupported" }))
    .mockResolvedValueOnce(Response.json({ status: "available", ...dates }));
  vi.stubGlobal("fetch", fetch);
  const { change } = setup({ claude: { mode: "none" }, codex: { mode: "projects", projects: [project] } });
  querySource("codex", session);
  expect(await screen.findByText(/Update Leadwright to look up older sessions/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Check this project" }));
  expect(await screen.findByRole("button", { name: "Add this session" })).toBeDisabled();
  changeMenuOrInput(screen.getByLabelText("Full session ID"), { target: { value: "different" } });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Add this session" })).toBeNull());
  expect(change).not.toHaveBeenCalled();
});

it("carries the ID to a fresh scoped lookup and asks for a client when the list cannot tell", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const current: ObservationSources = { claude: { mode: "sessions", sessions: [{ sessionId: claude, project }] }, codex: { mode: "none" } };
  const change = vi.fn();
  const cache = new QueryClient();
  function Picker() {
    const [seed, open] = useState<HistoryLookup>();
    return <>
      <HistoryLookupFallback lookup={{ session }} found={false} open={open} />
      <ObservationHistoryFields {...fields} value={current} set={change} seed={seed} />
    </>;
  }
  render(<QueryClientProvider client={cache}><Picker /></QueryClientProvider>);
  expect(screen.getByText("This session was not found in the current list.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Check older sessions" }));
  expect(screen.getByLabelText("Client for exact lookup")).toHaveFocus();
  expect(screen.getByLabelText("Full session ID")).toHaveValue(session);
  expect(screen.getByLabelText("Allowed project")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Check this project" })).toBeDisabled();
  expect(screen.queryByLabelText("Session label (optional)")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});

it("flags a tentative start and discards it without changing the saved window", () => {
  const { change, onPending } = setup({
    claude: { mode: "sessions", sessions: [{ sessionId: claude, project, history: { start: { kind: "now" } } }] },
    codex: { mode: "none" },
  });
  const common = screen.getByLabelText("Start for selected sessions");
  changeMenuOrInput(common, { target: { value: "all" } });
  expect(onPending).toHaveBeenLastCalledWith(true);
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Keep current start" }));
  expect(common).toHaveValue("now");
  expect(onPending).toHaveBeenLastCalledWith(false);
  expect(change).not.toHaveBeenCalled();
});
