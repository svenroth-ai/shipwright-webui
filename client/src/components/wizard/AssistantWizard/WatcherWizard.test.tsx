import { changeMenuOrInput } from "../../../test/changeMenuOrInput";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantWizard } from "./AssistantWizard";
import { WatcherSources } from "./WatcherSources";
import type { ObservationSources } from "../../../lib/assistantWizardApi";

const CHART = { version: 1, po: "you", leads: {} };
type Route = { status: number; body: unknown };

function stubFetch(routes: Record<string, Route>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const { status, body } = routes[`${init?.method ?? "GET"} ${url}`] ?? { status: 404, body: { error: "not_stubbed" } };
    return { ok: status < 300, status, json: async () => body };
  }));
  return calls;
}

function renderWizard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><AssistantWizard /></MemoryRouter></QueryClientProvider>);
}

const next = () => fireEvent.click(screen.getByTestId("assistant-wizard-next"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AssistantWizard — Watcher", () => {
  beforeEach(() => { HTMLElement.prototype.scrollIntoView ??= () => {}; });

  it("does not create or offer source fields if the installed Watcher is unavailable", async () => { // @covers FR-01.71
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: CHART },
      "GET /api/org/assistants/onboarding": { status: 200, body: { setup: "ready" } },
    });
    renderWizard();
    fireEvent.click(screen.getByTestId("assistant-wizard-watcher"));
    expect(await screen.findByText(/Watcher setup is unavailable/)).toBeVisible();
    expect(screen.queryByTestId("assistant-read-folders")).not.toBeInTheDocument();
    expect(screen.getByTestId("assistant-wizard-next")).toBeDisabled();
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    expect(screen.getByText("How would you like to start?")).toBeVisible();
    expect(calls.some(({ init }) => init?.method === "POST")).toBe(false);
  });

  it("requires a fresh source after folder removal and creates a watcher without starting a running daemon", async () => { // @covers FR-01.71
    const folder = "C:/synthetic/work";
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: CHART },
      "GET /api/projects": { status: 200, body: { data: [] } },
      "GET /api/org/assistants/onboarding": { status: 200, body: { setup: "ready", watcherReady: true } },
      "GET /api/org/assistants/daemon": { status: 200, body: { status: "running" } },
      "POST /api/org/assistants/read-folder-check": { status: 200, body: { access: "local" } },
      "POST /api/org/assistants/watcher-sources": { status: 200, body: { projects: [folder], protectedProjects: [], codex: [], claude: [], incomplete: false } },
      "POST /api/org/assistants": { status: 200, body: { id: "release-watcher", name: "Release Watcher", stage: "watches", status: "active" } },
    });
    renderWizard();
    fireEvent.click(screen.getByTestId("assistant-wizard-watcher"));
    expect(await screen.findByText("Add an allowed read folder first.")).toBeVisible();
    async function pickProject() {
      changeMenuOrInput(screen.getByLabelText("Add a folder by its full path"), { target: { value: folder } });
      fireEvent.click(screen.getByRole("button", { name: "Add folder" }));
      next();
      fireEvent.click(screen.getByRole("radio", { name: "Entire projects" }));
      changeMenuOrInput(screen.getByRole("button", { name: "Filter by client" }), { target: { value: "codex" } });
      fireEvent.click(await screen.findByRole("checkbox", { name: /^work/ }));
      const approval = screen.getByRole("dialog", { name: "Confirm source change" });
      fireEvent.click(within(approval).getByRole("button", { name: "Allow entire project" }));
    }
    await pickProject();
    expect(screen.getByTestId("assistant-wizard-next")).toBeEnabled();
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    fireEvent.click(screen.getByRole("button", { name: /Remove read folder/ }));
    const accessChange = screen.getByRole("dialog", { name: "Change access?" });
    fireEvent.click(within(accessChange).getByRole("button", { name: "Cancel" }));
    next();
    expect(screen.getByText("1 selected")).toBeVisible();
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    fireEvent.click(screen.getByRole("button", { name: /Remove read folder/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remove access and clear sources" }));
    expect(screen.getByTestId("assistant-wizard-next")).toBeDisabled();
    await pickProject();
    next();
    const focus = screen.getByLabelText("Learning focus (optional)");
    changeMenuOrInput(focus, { target: { value: "Release\u2028review" } });
    expect(screen.getByTestId("assistant-wizard-next")).toBeDisabled();
    changeMenuOrInput(focus, { target: { value: "Release review" } });
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    next();
    expect(screen.getByLabelText("Learning focus (optional)")).toHaveValue("Release review");
    changeMenuOrInput(screen.getByLabelText("Name", { exact: true }), { target: { value: "Release Watcher" } });
    expect(await screen.findByText(/Leadwright is running and will pick up the assistant/)).toBeVisible();
    expect(screen.queryByText(/Start Leadwright after saving/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create watcher" }));
    expect(await screen.findByText("Release Watcher is ready to watch")).toBeVisible();
    const saved = calls.filter(({ url, init }) => url === "/api/org/assistants" && init?.method === "POST");
    expect(saved).toHaveLength(1);
    const input = JSON.parse(String(saved[0]?.init?.body));
    expect(input).not.toHaveProperty("startDaemon");
    expect(input).toMatchObject({ watcher: true, record: {
      stage: "watches", watcherFocus: "Release review", readRoots: [folder], writeRoots: [],
      observationSources: { claude: { mode: "none" }, codex: { mode: "projects", projects: [folder] } },
    } });
    expect(calls.some(({ url }) => url.includes("skill-check"))).toBe(false);
  });
});
it("searches scoped sources and confirms replacements without losing the other client", async () => { // @covers FR-01.71
  const folder = "C:/synthetic/studio";
  const sessionId = "12345678-1234-4123-8123-123456789abc";
  const threadId = "12345678-1234-4123-8123-123456789fed";
  const at = "2026-12-20T08:00:00Z";
  const calls = stubFetch({
    "GET /api/projects": { status: 200, body: { data: [] } },
    "POST /api/org/assistants/watcher-sources": { status: 200, body: { projects: [folder], incomplete: true,
      claude: [{ sessionId, project: folder, at, title: "Planning" }, { sessionId: threadId, project: folder, at: "2026-12-20T08:00:42Z", title: "Planning" }],
      codex: [{ threadId, project: folder, at, rollout: "sessions/synthetic.jsonl" }] } },
  });
  function TestPicker() {
    const [value, set] = useState<ObservationSources>({
      claude: { mode: "projects", projects: [folder] },
      codex: { mode: "none" },
      modes: { claude: { learnFromMe: false, followWork: true } },
    });
    return <><WatcherSources folders={{ readRoots: [folder], protectedReadRoots: [] }} value={value} set={set} />
      <output data-testid="selection">{JSON.stringify(value)}</output></>;
  }
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><TestPicker /></MemoryRouter></QueryClientProvider>);
  const first = await screen.findByRole("checkbox", { name: /Planning.*56789abc/ });
  expect(screen.getByRole("checkbox", { name: /Planning.*56789fed/ })).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: /Title unavailable.*56789fed/ }));
  fireEvent.click(first);
  expect(screen.getByText(/replaces your whole-project selection/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  changeMenuOrInput(screen.getByRole("searchbox"), { target: { value: "other" } });
  expect(screen.queryByRole("dialog", { name: "Confirm source change" })).toBeNull();
  expect(screen.getByText(/No matching sessions/)).toBeVisible();
  changeMenuOrInput(screen.getByRole("searchbox"), { target: { value: sessionId } });
  fireEvent.click(screen.getByRole("button", { name: "Find session by ID" }));
  const exact = await screen.findByRole("checkbox", { name: /Planning/ });
  fireEvent.click(exact);
  fireEvent.click(screen.getByRole("button", { name: "Replace selection" }));
  const selection = () => JSON.parse(screen.getByTestId("selection").textContent ?? "");
  expect(selection()).toMatchObject({
    claude: { mode: "sessions", sessions: [{ sessionId, project: folder }] },
    codex: { mode: "sessions", sessions: [{ threadId, project: folder }] },
  });
  expect(selection().claude.sessions[0]).not.toHaveProperty("title");
  expect(calls.some(({ init }) => JSON.parse(String(init?.body ?? "{}")).session === sessionId)).toBe(true);
  expect(screen.getByText("The source list is incomplete.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Refresh sessions" }));
  fireEvent.click(screen.getByText("Review selection (2)"));
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(selection()).toEqual({ claude: { mode: "none" }, codex: { mode: "none" } });
});
