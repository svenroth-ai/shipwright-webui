/*
 * AssistantWizard.test.tsx — the new-assistant wizard end to end in jsdom
 * against a stubbed fetch (assistant-sessions WU 9A, AS-13): the synchronous
 * skill check shows before any task exists, a running intent task blocks
 * Finish, watches greys the approver, and Finish sends the record to
 * `POST /api/org/assistants` with pending and error states.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantWizard } from "./AssistantWizard";

const TASK_ID = "0b3c9a8e-0000-4000-8000-000000000001";
const CHECK = {
  skill: "content-publisher",
  durationMs: 900,
  intent: {
    purpose: "Publishes the approved content plan.",
    source: "derived", confirmed: false,
    capabilities: [{ id: "CAP-1", text: "Publish: one post per item" }],
    scenarios: [{ id: "SCN-1", text: "After the plan is approved" }],
    nonGoals: [{ id: "NG-1", text: "Write a draft itself" }],
  },
  underControl: false,
  changedSinceControl: false,
};
const CHART = { version: 1, po: "you", leads: { "content-planner": { domain: "content-planner", name: "Content planner", reports_to: null, manages: [], skill: "content-planner", stage: "acts", status: "active", output: "content plan" } } };

const OWNED_CHART = { ...CHART, leads: { "content-planner": { ...CHART.leads["content-planner"], skill: CHECK.skill } } };

type Route = { status: number; body: unknown } | (() => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>);

function stubFetch(routes: Record<string, Route>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    // The longest matching prefix wins (`.../skill-check-task/<id>` over `.../skill-check`).
    const key = Object.keys(routes)
      .filter((k) => `${init?.method ?? "GET"} ${url}`.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) return { ok: false, status: 404, json: async () => ({ error: "not_stubbed" }) };
    const r = routes[key];
    const { status, body } = typeof r === "function" ? await r() : r;
    return { ok: status < 300, status, json: async () => body };
  });
  vi.stubGlobal("fetch", fetchFn);
  return calls;
}

function renderWizard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AssistantWizard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const next = () => fireEvent.click(screen.getByTestId("assistant-wizard-next"));

async function walkToCheck() {
  fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
  fireEvent.click(screen.getByTestId("assistant-wizard-skill-folder-opt"));
  fireEvent.change(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "C:\\skills\\content-publisher" } });
  next();
  await screen.findByTestId("assistant-wizard-check-result");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AssistantWizard — step 3, the skill check", () => {
  // @covers FR-01.73
  // @covers FR-01.83
  it("shows the synchronous check result before any task exists, with a pending state while it runs", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: CHART },
      "GET /api/org/assistants/skill-check": async () => {
        await gate;
        return { status: 200, body: CHECK };
      },
    });
    renderWizard();
    fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
    fireEvent.click(screen.getByTestId("assistant-wizard-skill-folder-opt"));
    fireEvent.change(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "C:\\skills\\content-publisher" } });
    next();
    expect(await screen.findByTestId("assistant-wizard-check-pending")).toBeInTheDocument();
    release();
    expect(await screen.findByTestId("assistant-wizard-check-result")).toHaveTextContent("Publishes the approved content plan.");
    // The NG ticks come from the "checked" dispatch in an effect after the result renders, so wait
    // for them (a slow coverage run in CI saw the render in between).
    await waitFor(() => expect(screen.getByTestId("assistant-wizard-ng-NG-1")).toBeChecked());
    expect(screen.getByText(/Derived from the skill/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Use skill as is" })).toBeEnabled();
    expect(screen.queryByTestId("assistant-wizard-intent-task-create")).toBeNull();
    expect(calls.some((c) => c.url.includes("skill-check-task"))).toBe(false);
    expect(calls.find((c) => c.url.includes("skill-check?"))?.url).toContain(encodeURIComponent("C:\\skills\\content-publisher"));
    // The server starts a Leadwright process only for the wizard client's own header.
    expect(((calls.find((c) => c.url.includes("skill-check?"))?.init?.headers ?? {}) as Record<string, string>)["x-shipwright-client"]).toBe("wizard");
  });

  // @covers FR-01.73
  it("while the intent task runs the wizard cannot finish", async () => {
    stubFetch({
      "GET /api/org/org-chart": { status: 200, body: OWNED_CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "POST /api/org/assistants/skill-check-task": { status: 200, body: { taskId: TASK_ID, skill: "content-publisher", assistant: "content-publisher" } },
      [`GET /api/org/assistants/skill-check-task/${TASK_ID}`]: { status: 200, body: { taskId: TASK_ID, status: "pending", intent: null, changed: [], skillCommit: null, resultProblem: false } },
      "GET /api/org/assistants/wake-options": { status: 200, body: { options: [] } },
    });
    renderWizard();
    await walkToCheck();
    fireEvent.click(screen.getByTestId("assistant-wizard-intent-task-create"));
    await waitFor(() => expect(screen.getByTestId("assistant-wizard-intent-task")).toHaveAttribute("data-status", "pending"));
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-output"), { target: { value: "published post" } });
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-name"), { target: { value: "Content publisher" } });
    expect(screen.getByTestId("assistant-wizard-next")).toBeDisabled();
    expect(screen.getByTestId("assistant-wizard-blocker")).toHaveTextContent(/still running/);
    // Re-picking the same skill folder in step 2 does not drop the task.
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    fireEvent.change(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "C:\\skills\\content-publisher" } });
    next();
    next();
    next();
    expect(screen.getByTestId("assistant-wizard-blocker")).toHaveTextContent(/still running/);
    // WU 9B: a task that stays pending never blocks Finish for good; only the operator's own "stop waiting" lifts the block.
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    expect(screen.getByTestId("assistant-wizard-intent-task-detach")).toHaveTextContent("Stop waiting for it (the task stays on the board)");
    fireEvent.click(screen.getByTestId("assistant-wizard-intent-task-detach"));
    expect(screen.getByTestId("assistant-wizard-intent-task")).toHaveAttribute("data-status", "detached");
    next();
    next();
    expect(screen.getByTestId("assistant-wizard-next")).not.toBeDisabled();
  });

  // @covers FR-01.73
  it("the intent task targets the chosen assistant, warns it may change that skill, and one failed read does not let it go", async () => {
    const chart = { ...CHART, leads: { "content-planner": { ...CHART.leads["content-planner"], skill: "planning-skill" } } };
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: chart },
      "GET /api/org/assistants/skill-check": { status: 200, body: { ...CHECK, skill: "planning-skill" } },
      "POST /api/org/assistants/skill-check-task": { status: 200, body: { taskId: TASK_ID, skill: "content-planner", assistant: "content-planner" } },
      [`GET /api/org/assistants/skill-check-task/${TASK_ID}`]: { status: 502, body: { error: "leadwright_transport_failed" } },
    });
    renderWizard();
    fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
    fireEvent.click((await screen.findAllByTestId("assistant-wizard-skill-opt"))[0]);
    next();
    await screen.findByTestId("assistant-wizard-check-result");
    expect(screen.getByTestId("assistant-wizard-intent-task-owner")).toHaveTextContent("original skill");
    fireEvent.click(screen.getByTestId("assistant-wizard-intent-task-create"));
    // One failed read is not "cannot be read" (that waits for polling to give up); stopping is offered all the same (WU 9B).
    await screen.findByText(/Finish waits until the intent step/);
    expect(screen.getByTestId("assistant-wizard-intent-task-detach")).not.toHaveTextContent("cannot be read");
    const post = calls.find((c) => c.init?.method === "POST" && c.url.endsWith("/skill-check-task"));
    expect(JSON.parse(String(post?.init?.body))).toEqual({ skill: "content-planner" });
  });

  // @covers FR-01.71
  it("a create whose outcome is unknown keeps the button disabled and points to the board, never inviting a second task (WU 9B)", async () => {
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: OWNED_CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "POST /api/org/assistants/skill-check-task": { status: 502, body: { error: "leadwright_reply_invalid", outcomeUnknown: true } },
    });
    renderWizard();
    await walkToCheck();
    fireEvent.click(screen.getByTestId("assistant-wizard-intent-task-create"));
    const error = await screen.findByTestId("assistant-wizard-intent-task-error");
    expect(error).toHaveTextContent("Look for the task on the board before trying again");
    expect(error).not.toHaveTextContent("Org page");
    expect(screen.getByTestId("assistant-wizard-intent-task-create")).toBeDisabled();
    fireEvent.click(screen.getByTestId("assistant-wizard-intent-task-create"));
    expect(calls.filter((c) => c.init?.method === "POST")).toHaveLength(1);
  });

  // @covers FR-01.71
  it("a task created for one skill says so when another skill is checked afterwards (WU 9B)", async () => {
    stubFetch({
      "GET /api/org/org-chart": { status: 200, body: OWNED_CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "POST /api/org/assistants/skill-check-task": { status: 200, body: { taskId: TASK_ID, skill: "older-skill", assistant: "content-planner" } },
      [`GET /api/org/assistants/skill-check-task/${TASK_ID}`]: { status: 200, body: { taskId: TASK_ID, status: "pending", intent: null, changed: [], skillCommit: null, resultProblem: false } },
    });
    renderWizard();
    await walkToCheck();
    fireEvent.click(screen.getByTestId("assistant-wizard-intent-task-create"));
    expect(await screen.findByTestId("assistant-wizard-intent-task-other-skill")).toHaveTextContent("This intent task is for /older-skill");
  });
});

describe("AssistantWizard — leaving step 3 while the intent task is being created", () => {
  // @covers FR-01.73
  it("Back before the create reply still records the task, and Finish waits for it", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    stubFetch({
      "GET /api/org/org-chart": { status: 200, body: OWNED_CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "POST /api/org/assistants/skill-check-task": async () => {
        await gate;
        return { status: 200, body: { taskId: TASK_ID, skill: "content-publisher", assistant: "content-publisher" } };
      },
      [`GET /api/org/assistants/skill-check-task/${TASK_ID}`]: { status: 200, body: { taskId: TASK_ID, status: "pending", intent: null, changed: [], skillCommit: null, resultProblem: false } },
      "GET /api/org/assistants/wake-options": { status: 200, body: { options: [] } },
    });
    renderWizard();
    await walkToCheck();
    fireEvent.click(screen.getByTestId("assistant-wizard-intent-task-create"));
    await waitFor(() => expect(screen.getByTestId("assistant-wizard-next")).toBeDisabled());
    fireEvent.click(screen.getByTestId("assistant-wizard-back"));
    release();
    await waitFor(() => expect(screen.getByTestId("assistant-wizard-step-skill")).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 20));
    next();
    await waitFor(() => expect(screen.getByTestId("assistant-wizard-intent-task")).toHaveAttribute("data-status", "pending"));
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-output"), { target: { value: "published post" } });
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-name"), { target: { value: "Content publisher" } });
    expect(screen.getByTestId("assistant-wizard-next")).toBeDisabled();
    expect(screen.getByTestId("assistant-wizard-blocker")).toHaveTextContent(/still running/);
  });
});

describe("AssistantWizard — step 4 and Finish", () => {
  // @covers FR-01.73
  it("shows the accepted start while a stale status response finishes and waits for fresh running status", async () => {
    let reads = 0;
    let releaseStale!: () => void;
    let releaseFresh!: () => void;
    const stale = new Promise<void>((resolve) => { releaseStale = resolve; });
    const fresh = new Promise<void>((resolve) => { releaseFresh = resolve; });
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "GET /api/org/assistants/wake-options": { status: 200, body: { options: [] } },
      "GET /api/org/assistants/daemon": async () => {
        const request = ++reads;
        if (request === 2) await stale;
        if (request >= 3) await fresh;
        return { status: 200, body: { status: request >= 3 ? "running" : "stopped" } };
      },
      "POST /api/org/assistants": { status: 200, body: { id: "observer", name: "Observer", stage: "watches", status: "active",
        daemon: { status: "unknown", transition: "starting" } } },
    });
    const client = renderWizard();
    await walkToCheck();
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-output"), { target: { value: "observations" } });
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-name"), { target: { value: "Observer" } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Start Leadwright after saving" }));
    void client.invalidateQueries({ queryKey: ["org-daemon"] });
    await waitFor(() => expect(reads).toBe(2));
    next();
    expect(await screen.findByText(/Starting Leadwright/)).toBeVisible();
    const staleCall = calls.filter(({ url }) => url === "/api/org/assistants/daemon")[1];
    expect(staleCall?.init?.signal?.aborted).toBe(true);
    await act(async () => releaseStale());
    expect(screen.getByText(/Starting Leadwright/)).toBeVisible();
    expect(screen.queryByText(/Leadwright is stopped/)).not.toBeInTheDocument();
    await act(async () => releaseFresh());
    expect(await screen.findByText(/Leadwright will pick it up automatically/)).toBeVisible();
  });

  // @covers FR-01.73
  it("clears a stale daemon opt-in and follows the saved assistant's start to its confirmed result", async () => {
    let daemon: { status: string; startFailed?: boolean } = { status: "stopped" };
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "GET /api/org/assistants/wake-options": { status: 200, body: { options: [] } },
      "GET /api/org/assistants/daemon": () => ({ status: 200, body: daemon }),
      "POST /api/org/assistants": () => {
        daemon = { status: "stopped", startFailed: true };
        return { status: 200, body: { id: "observer", name: "Observer", stage: "watches", status: "active",
          daemon: { status: "unknown", transition: "starting" } } };
      },
    });
    const client = renderWizard();
    await walkToCheck();
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-output"), { target: { value: "observations" } });
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-name"), { target: { value: "Observer" } });
    const checkbox = () => screen.getByRole("checkbox", { name: "Start Leadwright after saving" });
    expect(await screen.findByRole("checkbox", { name: "Start Leadwright after saving" })).not.toBeChecked();
    fireEvent.click(checkbox());
    expect(checkbox()).toBeChecked();
    await act(async () => client.setQueryData(["org-daemon"], { status: "running" }));
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Start Leadwright after saving" })).toBeNull());
    await act(async () => client.setQueryData(["org-daemon"], { status: "stopped" }));
    expect(await screen.findByRole("checkbox", { name: "Start Leadwright after saving" })).not.toBeChecked();
    fireEvent.click(checkbox());
    next();
    expect(await screen.findByText(/Leadwright could not start/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Manage Leadwright" })).toHaveAttribute("href", "/org");
    const created = calls.filter((c) => c.init?.method === "POST");
    expect(created).toHaveLength(1);
    expect(JSON.parse(String(created[0]?.init?.body))).toMatchObject({ startDaemon: true,
      record: { observationSources: { claude: { mode: "none" }, codex: { mode: "none" } } } });
  });

  // @covers FR-01.73
  it("watches greys the approver; proposes + 'Content plan approved — Content planner' creates with approver you", async () => {
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "GET /api/org/assistants/wake-options": {
        status: 200,
        body: { options: [{ type: "output_approved", from: "content-planner", label: "Content plan approved — Content planner", sourceStatus: "active" }] },
      },
      "POST /api/org/assistants": { status: 200, body: { id: "content-publisher", name: "Content publisher", stage: "proposes", status: "active" } },
    });
    renderWizard();
    await walkToCheck();
    next();
    expect(screen.getByTestId("assistant-wizard-approver")).toBeDisabled();
    fireEvent.click(screen.getByTestId("assistant-wizard-stage-proposes"));
    expect(screen.getByTestId("assistant-wizard-approver")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("assistant-wizard-wake-event"));
    await waitFor(() => expect(screen.getByTestId("assistant-wizard-event")).not.toBeDisabled());
    fireEvent.change(screen.getByTestId("assistant-wizard-event"), { target: { value: "output_approved|content-planner" } });
    fireEvent.change(screen.getByTestId("assistant-wizard-output"), { target: { value: "published post" } });
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-name"), { target: { value: "Content publisher" } });
    next();
    expect(await screen.findByTestId("assistant-wizard-created")).toHaveTextContent("Content publisher is set up");
    const post = calls.find((c) => c.init?.method === "POST" && c.url === "/api/org/assistants");
    const sent = JSON.parse(String(post?.init?.body)) as { id: string; record: Record<string, unknown> };
    expect(sent.id).toBe("content-publisher");
    expect(sent.record).toMatchObject({ stage: "proposes", approver: "you", wake: { event: { type: "output_approved", from: "content-planner" } }, skill: "content-publisher" });
  });

  // @covers FR-01.73
  it("a refusal says nothing was written; only a network failure says the server could not be reached", async () => {
    let fail: "refuse" | "network" = "refuse";
    stubFetch({
      "GET /api/org/org-chart": { status: 200, body: CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "GET /api/org/assistants/wake-options": { status: 200, body: { options: [] } },
      "POST /api/org/assistants": () => {
        if (fail === "network") throw new TypeError("Failed to fetch");
        return { status: 409, body: { error: "invalid_state" } };
      },
    });
    renderWizard();
    await walkToCheck();
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-output"), { target: { value: "published post" } });
    next();
    fireEvent.change(screen.getByTestId("assistant-wizard-name"), { target: { value: "Content publisher" } });
    next();
    const refused = await screen.findByTestId("assistant-wizard-finish-error");
    expect(refused).toHaveTextContent("The server refused (invalid_state). Nothing was written.");
    expect(refused).not.toHaveTextContent(/reach/);
    expect(refused).toHaveTextContent("Nothing was written.");
    fail = "network";
    next();
    await waitFor(() => expect(screen.getByTestId("assistant-wizard-finish-error")).toHaveTextContent("Couldn't reach the server"));
  });
});

const draft = {
  revision: 7, messages: [{ role: "user", text: "Summarise changes" }, { role: "assistant", text: "Here is the proposal." }],
  ready: true, costUsd: 0.06, audit: "Review the title.",
  plan: { name: "brief", intent: "Summarise changes", instructions: "Read notes", scenarios: ["A note arrives"],
    boundaries: ["No external delivery"], capabilities: ["List changes"], step: { name: "trim", config: {},
      transform: { code: "input => input.trim()", tests: [{ input: " A ", expected: "A" }] } } },
};
const creatorButton = (name: RegExp) => screen.getByRole("button", { name });
const begin = () => fireEvent.click(creatorButton(/Create a new skill/));

// @covers FR-01.84
it("keeps draft code optional, requires a fresh decision on conflict and never retries a paid action", async () => {
  const results = [{ status: 200, body: draft }, { status: 409, body: { error: "conflict" } },
    { status: 200, body: { ...draft, revision: 9 } }, { status: 200, body: { ...draft, folder: "/tmp/brief", revision: 10 } }];
  const calls = stubFetch({ "POST /api/org/skill-creator": () => results.shift()!,
    "GET /api/org/assistants/skill-check": { status: 200, body: CHECK } });
  renderWizard();
  begin();
  const save = await screen.findByRole("button", { name: "Save and check skill" });
  expect(screen.getByText(/input =>/)).not.toBeVisible();
  fireEvent.click(screen.getByText(/Automated step/));
  fireEvent.click(screen.getByText("View code"));
  expect(screen.getByText(/input =>/)).toBeVisible();
  const reply = screen.getByLabelText("What would you change?");
  fireEvent.change(reply, { target: { value: "Please revise" } });
  expect(save).toBeDisabled();
  fireEvent.change(reply, { target: { value: "" } });
  fireEvent.click(save);
  await screen.findByText(/draft changed/);
  expect(save).toBeDisabled();
  fireEvent.click(creatorButton(/Check again/));
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await screen.findByTestId("assistant-wizard-check-result");
  expect(calls.filter(c => c.url.endsWith("/skill-creator")).map(c => JSON.parse(String(c.init?.body)))).toEqual([
    { action: "read" }, { action: "save", revision: 7 }, { action: "read" }, { action: "save", revision: 9 },
  ]);
});

// @covers FR-01.84
it("does not silently continue another template or mutate the original skill", async () => {
  const empty = { revision: 8, ready: false, messages: [], costUsd: null };
  const results = [{ ...draft, base: "/skills/older" }, empty, { ...draft, ready: false, audit: undefined }];
  const calls = stubFetch({ "POST /api/org/skill-creator": () => ({ status: 200, body: results.shift() }) });
  renderWizard();
  fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
  fireEvent.click(screen.getByTestId("assistant-wizard-skill-folder-opt"));
  fireEvent.change(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "/skills/new" } });
  fireEvent.click(creatorButton(/Tailor a copy/));
  await screen.findByText("older");
  expect(screen.queryByText("Save and check skill")).toBeNull();
  fireEvent.click(creatorButton(/Continue previous/));
  expect(creatorButton(/Save and check/)).toBeVisible();
  fireEvent.click(creatorButton(/Start over/));
  fireEvent.click(creatorButton(/Cancel/));
  fireEvent.click(creatorButton(/Start over/));
  fireEvent.click(creatorButton(/Clear conversation/));
  fireEvent.change(await screen.findByLabelText("Your goal"), { target: { value: "Make a shorter brief" } });
  fireEvent.click(creatorButton(/Send to Claude/));
  await screen.findByLabelText("What would you change?");
  expect(screen.queryByText("Save and check skill")).toBeNull();
  expect(calls.filter(c => c.url.endsWith("/skill-creator")).map(c => JSON.parse(String(c.init?.body)))).toEqual([
    { action: "read" }, { action: "discard", revision: 7 },
    { action: "turn", base: "/skills/new", message: "Make a shorter brief", revision: 8 },
  ]);
});

// @covers FR-01.84
it("asks again after reloading a different draft from another tab", async () => {
  const results = [{ status: 200, body: { ...draft, base: "/skills/first" } }, { status: 409, body: { error: "conflict" } },
    { status: 200, body: { ...draft, base: "/skills/second", revision: 12 } }];
  stubFetch({ "POST /api/org/skill-creator": () => results.shift()! });
  renderWizard();
  fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
  fireEvent.click(screen.getByTestId("assistant-wizard-skill-folder-opt"));
  fireEvent.change(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "/skills/new" } });
  fireEvent.click(creatorButton(/Tailor a copy/));
  fireEvent.click(await screen.findByText("Continue previous conversation"));
  fireEvent.click(creatorButton(/Save and check/));
  fireEvent.click(await screen.findByText("Check again"));
  await screen.findByText("second");
  expect(screen.queryByText("Save and check skill")).toBeNull();
  expect(creatorButton(/Continue previous/)).toBeVisible();
});
