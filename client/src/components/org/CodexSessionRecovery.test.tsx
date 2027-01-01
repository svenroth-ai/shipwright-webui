import { changeMenuOrInput } from "../../test/changeMenuOrInput";
// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { CodexSessionControlRequest, CodexSessionControlView, ObservationSources } from "../../lib/assistantWizardApi";
import { CodexSessionRecovery } from "./CodexSessionRecovery";

const thread = "12345678-1234-4123-8123-123456789abc";
const folder = "C:/Work/Release notes";
const sources: ObservationSources = {
  claude: { mode: "none" },
  codex: { mode: "sessions", sessions: [{ threadId: thread, project: "C:/Synthetic/Release" }] },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(respond: (request: CodexSessionControlRequest) => Response, stored = sources) {
  const calls: CodexSessionControlRequest[] = [];
  const query = new QueryClient();
  vi.stubGlobal("fetch", vi.fn(async (target: string, init?: RequestInit) => {
    expect(target).toBe("/api/org/assistants/planner/codex-session/" + thread);
    const request = JSON.parse(String(init?.body)) as CodexSessionControlRequest;
    calls.push(request);
    return respond(request);
  }));
  render(<QueryClientProvider client={query}><CodexSessionRecovery id="planner" sources={stored} revision={7} /></QueryClientProvider>);
  return calls;
}

const inspected = (overrides: Partial<Extract<CodexSessionControlView, { result: "inspected" }>> = {}) =>
  Response.json({ result: "inspected", revision: 7, candidates: [folder], selected: [], incomplete: false, replayActive: false, ...overrides });
const button = (name: string) => screen.getByRole("button", { name });
const select = () => changeMenuOrInput(screen.getByLabelText("Saved session"), { target: { value: thread } });

// @covers FR-01.71
it("requires saved exact consent before asking for a separate re-review", async () => {
  let selected: string[] = [];
  let rev = 7;
  let replayActive = false;
  const calls = mount((request) => {
    if (request.action === "inspect") return inspected({ revision: rev, selected, replayActive });
    expect(request.revision).toBe(rev);
    rev++;
    if (request.action === "save-folders") {
      selected = request.folders;
      return Response.json({ result: "saved", revision: rev });
    }
    replayActive = true;
    return Response.json({ result: "queued", revision: rev });
  });
  select();
  expect(calls).toEqual([]);
  fireEvent.click(button("Check this session"));
  fireEvent.click(await screen.findByRole("checkbox", { name: folder }));
  expect((button("Review this session again") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button("Confirm folders"));
  await screen.findByText("Working folders saved for this session.");
  await waitFor(() => expect((button("Review this session again") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button("Review this session again"));
  fireEvent.click(button("Cancel"));
  expect(calls.some(({ action }) => action === "replay")).toBe(false);
  fireEvent.click(button("Review this session again"));
  fireEvent.click(button("Confirm re-review"));
  await screen.findByText("A re-review is already in progress. See Observation sources.");
  expect(calls.filter(({ action }) => action !== "inspect")).toEqual([
    { action: "save-folders", revision: 7, folders: [folder] },
    { action: "replay", revision: 8 },
  ]);
});

// @covers FR-01.71
it("allows explicit withdrawal if the rollout is unavailable and retains the revision guard", async () => {
  const calls = mount((request) => request.action === "inspect"
    ? Response.json({ error: "codex_session_refused" }, { status: 409 })
    : Response.json({ result: "saved", revision: 8 }));
  select();
  fireEvent.click(button("Check this session"));
  expect(await screen.findByRole("alert")).toHaveTextContent("could not verify this session");
  fireEvent.click(button("Remove added folders"));
  expect(calls).toEqual([{ action: "inspect" }]);
  fireEvent.click(button("Cancel"));
  fireEvent.click(button("Remove added folders"));
  fireEvent.click(button("Confirm removal"));
  await screen.findByText("Working folders saved for this session.");
  expect(calls).toContainEqual({ action: "save-folders", folders: [], revision: 7 });
});

// @covers FR-01.71
it("keeps an older backend read-only and omits project observers from recovery", async () => {
  const calls = mount(() => Response.json({ result: "unsupported" }));
  select();
  fireEvent.click(button("Check this session"));
  await screen.findByText("Update Leadwright to use session recovery.");
  expect(screen.queryByText("Review this session again")).toBeNull();
  expect(calls).toEqual([{ action: "inspect" }]);
  cleanup();
  const projectCalls = mount(() => inspected(), { ...sources, codex: { mode: "projects", projects: ["C:/Synthetic"] } });
  expect(screen.queryByLabelText("Saved session")).toBeNull();
  expect(projectCalls).toEqual([]);
});
