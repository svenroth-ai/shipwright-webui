import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantWizard } from "./AssistantWizard";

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
      fireEvent.change(screen.getByLabelText("Add a folder by its full path"), { target: { value: folder } });
      fireEvent.click(screen.getByRole("button", { name: "Add folder" }));
      const provider = await screen.findByRole("group", { name: "Codex" });
      fireEvent.change(within(provider).getByRole("combobox"), { target: { value: "projects" } });
      fireEvent.click(await within(provider).findByRole("checkbox", { name: /^work/ }));
    }
    await pickProject();
    expect(screen.getByTestId("assistant-wizard-next")).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /Remove read folder/ }));
    expect(screen.getByTestId("assistant-wizard-next")).toBeDisabled();
    await pickProject();
    const focus = screen.getByLabelText("Learning focus (optional)");
    fireEvent.change(focus, { target: { value: "Release\u2028review" } });
    expect(screen.getByTestId("assistant-wizard-next")).toBeDisabled();
    fireEvent.change(focus, { target: { value: "Release review" } });
    next();
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    expect(screen.getByLabelText("Learning focus (optional)")).toHaveValue("Release review");
    next();
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Release Watcher" } });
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
