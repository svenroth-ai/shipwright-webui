import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantDestinations } from "./AssistantDestinations";
import { AssistantObservationScope } from "./AssistantObservationScope";
import { OrgDaemonControls } from "./OrgDaemonControls";
import { INITIAL_STATE } from "../wizard/AssistantWizard/assistantWizardState";
import { RootsFields } from "../wizard/AssistantWizard/wizardFields";
import { OrgOnboarding } from "./OrgOnboarding";

function show(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>);
}

const reply = (body: unknown, status = 200) => Response.json(body, { status });
const session = "12345678-1234-4123-8123-123456789abc";
afterEach(() => vi.unstubAllGlobals());

describe("organisation controls", () => {
  // @covers FR-01.85
  it("separates receiver setup, per-target automation and evidence of receipt", async () => {
    const target = "claude:" + session;
    const destination = { client: "claude", sessionId: session, project: "C:/Demo", expiresAt: "2099-01-01T00:00:00Z" };
    const writes: unknown[] = [];
    let enabled = false;
    let automatic = {};
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("observation-sources")) return reply({ claude: [], codex: [], projects: [] });
      if (url.endsWith("/message-destinations")) return reply({
        rev: 1 + writes.length, targets: [destination], automatic, canAutomate: true, editable: true,
      });
      if (url.includes("/pending?history=observer")) return reply({ supported: true, proposals: [
        { id: "first", destination, delivery: "handed-off", text: "Await confirmation." },
        { id: "second", destination, delivery: "acknowledged", text: "Received." },
      ] });
      if (url.endsWith("/message-hooks")) return reply({ settings: { hooks: {} } });
      if (url.endsWith("/observer/access")) {
        const request = JSON.parse(String(init?.body));
        if (request.action !== "status") {
          writes.push(request);
          if (request.kind === "connection") enabled = request.action === "enable";
          else automatic = { [target]: request.maxPerDay };
        }
        return reply({ enabled });
      }
      return reply([]);
    }));
    show(<AssistantDestinations id="observer" stage="acts" />);
    fireEvent.click(screen.getByText("Manage destinations"));
    fireEvent.click(await screen.findByText("Message history"));
    await screen.findByText("Receipt confirmed");
    await screen.findByText("Handed off · Receipt unconfirmed");
    fireEvent.click(screen.getByText("Delivery settings"));
    fireEvent.click(await screen.findByText("Set up Claude Code once"));
    fireEvent.click(screen.getByText("Preview settings"));
    await screen.findByText("Copy settings");
    expect(writes).toEqual([]);
    expect(screen.queryByText("Allow without review")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enable pickup" }));
    fireEvent.click(await screen.findByText("Allow without review"));
    await screen.findByText("Delivery settings · Automatic");
    expect(writes).toEqual([
      { action: "enable", kind: "connection", revision: 1, target },
      { action: "enable", kind: "automation", revision: 1, target, maxPerDay: 1 },
    ]);
  });

  it("keeps message access separate for two clients with the same session ID", async () => {
    let targets: unknown[] = [];
    const requests: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("observation-sources")) return reply({ projects: ["C:/Alpha"], incomplete: false,
        claude: [{ sessionId: session, project: "C:/Alpha", at: "" }],
        codex: [{ threadId: session, project: "C:/Alpha", rollout: "sessions/test.jsonl", at: "" }] });
      if (!url.includes("message-destinations")) return reply([]);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        targets = body.targets;
        requests.push(body);
        return reply({ saved: true });
      }
      return reply({ rev: requests.length + 1, targets, editable: true });
    }));
    show(<AssistantDestinations id="observer" stage="proposes" />);
    fireEvent.click(screen.getByRole("button", { name: "Manage destinations" }));
    const picker = await screen.findByRole("combobox", { name: "Destination session" });
    const codex = within(picker).getByRole("option", { name: /Codex/ }) as HTMLOptionElement;
    expect(screen.queryByRole("button", { name: "Allow session" })).not.toBeInTheDocument();
    fireEvent.change(picker, { target: { value: codex.value } });
    fireEvent.click(screen.getByRole("button", { name: "Allow session" }));
    const remove = await screen.findByRole("button", { name: "Remove access" });
    expect(requests).toEqual([{ rev: 1, targets: [{ client: "codex", project: "C:/Alpha", sessionId: session, expiresAt: expect.any(String) }] }]);
    fireEvent.click(remove);
    await screen.findByText("No sessions allowed.");
    expect(requests[1]).toEqual({ rev: 2, targets: [] });
  });

  it("shows the setup step once and saves the selected folders and projects @FR-01.73", async () => { // @covers FR-01.73
    const fetch = vi.fn(async (_url, init) => init?.method === "POST"
      ? reply({ setup: "blocked", findings: ["setup-folders"] })
      : reply({ setup: "missing", canSetup: true, findings: ["daemon-config"], projects: [{ id: "alpha", name: "Alpha" }] }));
    vi.stubGlobal("fetch", fetch);
    show(<OrgOnboarding />);
    expect(await screen.findByRole("heading", { name: "Set up Leadwright" })).toBeVisible();
    expect(screen.queryByText(/install leadwright/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set up Leadwright" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Protect cloud folders" }));
    const sync = screen.getByRole("textbox", { name: "Cloud folders on this computer" });
    expect(sync).toBeRequired();
    expect(screen.getByRole("textbox", { name: /Additional skill folders/ })).not.toBeRequired();
    expect(screen.queryByRole("textbox", { name: /Approved synced project/ })).not.toBeInTheDocument();
    const help = screen.getByRole("button", { name: "Help with cloud folders" });
    expect(help).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(help);
    expect(help).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Listing a folder grants no access/)).toBeVisible();
    fireEvent.change(sync, { target: { value: " C:/sync\n" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Set up Leadwright" }));
    expect(await screen.findByText(/Use existing local directories/)).toBeVisible();
    const write = fetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(write?.[1]?.body ?? "")).toEqual({ projectIds: ["alpha"], syncRoots: ["C:/sync"], skillRoots: [] });
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.queryByText(/Use existing local directories/)).not.toBeInTheDocument());
  });

  it("asks for a status check before retrying an unconfirmed setup @FR-01.73", async () => { // @covers FR-01.73
    let complete!: () => void;
    const pending = new Promise<void>((resolve) => { complete = resolve; });
    const fetch = vi.fn(async (_url, init) => {
      if (init?.method === "POST") {
        await pending;
        return reply({ setup: "blocked", findings: ["setup-call-failed"] });
      }
      return reply({ setup: "missing", canSetup: true, findings: ["daemon-config"], projects: [] });
    });
    vi.stubGlobal("fetch", fetch);
    show(<OrgOnboarding />);
    fireEvent.click(await screen.findByRole("radio", { name: /Local only/ }));
    fireEvent.click(screen.getByRole("button", { name: "Set up Leadwright" }));
    expect(await screen.findByText(/securing local credentials/)).toHaveAttribute("role", "status");
    complete();
    expect(await screen.findByText(/Leadwright did not confirm the request/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Set up Leadwright" })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Check again" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Set up Leadwright" })).toBeEnabled());
    const writes = fetch.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0]?.[1]?.body ?? "")).toMatchObject({ syncRoots: [], localOnly: true });
  });

  it("classifies each folder before showing protected consent and removes consent with its row @FR-01.73", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return reply({ data: [] });
      const { folder } = JSON.parse(String(init.body));
      return reply({ access: folder === "C:/sync/Briefs" ? "protected" : "local" });
    });
    vi.stubGlobal("fetch", fetch);
    function Form() {
      const [answers, set] = useState(INITIAL_STATE.answers);
      return <><RootsFields answers={answers} set={(patch) => set((current) => ({ ...current, ...patch }))} />
        <output>{answers.protectedReadRoots.join(",")}</output></>;
    }
    show(<Form />);
    const field = screen.getByTestId("assistant-wizard-read-roots");
    for (const folder of ["C:/local", "C:/sync/Briefs"]) {
      fireEvent.change(field, { target: { value: folder } });
      fireEvent.click(screen.getByRole("button", { name: "Add folder" }));
    }
    const consent = await screen.findByRole("checkbox", { name: /Allow this exact folder/ });
    expect(screen.getAllByRole("checkbox", { name: /Allow this exact folder/ })).toHaveLength(1);
    fireEvent.click(consent);
    expect(screen.getByRole("status")).toHaveTextContent("C:/sync/Briefs");
    fireEvent.click(screen.getByRole("button", { name: "Remove read folder C:/sync/Briefs" }));
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.getByText("C:/local")).toBeVisible();
  });

  it("uses the shared stop confirmation and sends nothing on cancel @FR-01.73", async () => { // @covers FR-01.73
    let running = true;
    const fetch = vi.fn(async (_url, init) => {
      if (init?.method === "POST") running = false;
      return reply({ status: running ? "running" : "stopped" });
    });
    vi.stubGlobal("fetch", fetch);
    show(<OrgDaemonControls />);
    const stop = await screen.findByRole("button", { name: "Stop Leadwright" });
    fireEvent.click(stop);
    const dialog = await screen.findByRole("dialog", { name: "Stop Leadwright?" });
    expect(within(dialog).getByText(/every assistant/)).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    fireEvent.click(stop);
    fireEvent.click(await screen.findByRole("button", { name: "Stop for all assistants" }));
    expect(await screen.findByText("Leadwright is stopped.")).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/daemon\/stop$/), expect.objectContaining({ body: '{"confirm":true}' }));
  });

  it("keeps the exact selected ID accessible and uses it for lookup and save @FR-01.73", async () => { // @covers FR-01.73
    const fetch = vi.fn(async (url: string, init) => {
      if (init?.method === "POST") return reply({ saved: true });
      if (url.endsWith("/observation-scope")) return reply({ rev: 2, sources: null, editable: true });
      if (url.endsWith("/projects")) return reply({ data: [
        { id: "alpha", name: "Registered Alpha", path: "c:\\ALPHA" },
        { id: "different", name: "Registered Alpha", path: "C:/elsewhere/Alpha" },
      ] });
      return reply({ projects: ["C:/Alpha", "C:/elsewhere/Alpha"], claude: [], codex: [
        { threadId: session, rollout: "sessions/fixture.jsonl", project: "C:/Alpha", at: "2026-12-16T09-30-00" },
        ...["abd", "abe"].map((suffix) => ({
          threadId: `12345678-1234-4123-8123-123456789${suffix}`,
          rollout: `sessions/${suffix}.jsonl`, project: "C:/elsewhere/Alpha", at: "2026-12-16T09-30-00",
        })),
        { threadId: "12345678-1234-4123-8123-123456789abf", rollout: "sessions/undated.jsonl", project: "C:/Alpha", at: "" },
      ], incomplete: false });
    });
    vi.stubGlobal("fetch", fetch);
    show(<AssistantObservationScope id="observer" stage="acts" />);
    fireEvent.click(screen.getByRole("button", { name: "Manage observation access" }));
    fireEvent.click(await screen.findByRole("button", { name: "Choose new access" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Find by full session ID" }), { target: { value: session } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Find session" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Find session" }));
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url.endsWith(`?session=${session}&assistant=observer`))).toBe(true));
    const mode = within(screen.getByRole("group", { name: "Codex" })).getByRole("combobox");
    fireEvent.change(mode, { target: { value: "projects" } });
    expect(await screen.findByRole("checkbox", { name: "Registered Alpha C:/Alpha" })).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Registered Alpha C:/elsewhere/Alpha" })).toBeVisible();
    fireEvent.change(mode, { target: { value: "sessions" } });
    expect(screen.queryByText("12345678…56789abc")).not.toBeInTheDocument();
    const times = screen.getAllByText("Dec 16, 2026, 09:30:00");
    expect(times).toHaveLength(3);
    expect(times[0]).toHaveAttribute("datetime", "2026-12-16T09:30:00");
    expect(screen.getByText("Session date unavailable")).toBeVisible();
    expect(screen.queryByText("Previously selected")).not.toBeInTheDocument();
    expect(screen.getByText("12345678…56789abd")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("12345678…56789abe")).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(within(screen.getByRole("group", { name: "Codex" })).getByRole("button", { name: "Show full session IDs" }));
    expect([...document.querySelectorAll("code")].some((node) => node.textContent === session)).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`Registered Alpha.*${session}`) }));
    const learn = screen.getByRole("checkbox", { name: "Learn from me" });
    const work = screen.getByRole("checkbox", { name: "Follow the work" });
    expect(learn).toBeChecked();
    expect(work).not.toBeChecked();
    fireEvent.click(work);
    expect(learn).toBeChecked();
    expect(work).toBeChecked();
    fireEvent.click(learn);
    fireEvent.click(work);
    expect(screen.getByRole("button", { name: "Save observation access" })).toBeDisabled();
    fireEvent.click(work);
    fireEvent.click(screen.getByRole("button", { name: "Save observation access" }));
    await screen.findByRole("button", { name: "Manage observation access" });
    const write = fetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(write?.[1]?.body ?? "")).toMatchObject({ rev: 2, sources: { modes: { codex: { learnFromMe: false, followWork: true } }, claude: { mode: "none" }, codex: { sessions: [{ threadId: session }] } } });
  });
});
