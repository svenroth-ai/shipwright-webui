import { changeMenuOrInput } from "../../../test/changeMenuOrInput";
/*
 * AssistantWizard.test.tsx — the new-assistant wizard end to end in jsdom
 * against a stubbed fetch (assistant-sessions WU 9A, AS-13): the synchronous
 * skill check shows before any task exists, a running intent task blocks
 * Finish, watches greys the approver, and Finish sends the record to
 * `POST /api/org/assistants` with pending and error states.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AssistantWizard } from "./AssistantWizard";
import { creatorDraftScope, markCreatorAttachment, pendingCreatorAttachment, readCreatorUnsent, storeCreatorUnsent } from "./creatorDraftStorage";
import { mockCreatorSocket } from "../../../test/fakeCreatorSocket";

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

type Route = { status: number; body: unknown } | ((init?: RequestInit) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>);

function stubFetch(routes: Record<string, Route>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith("/skill-creator/chat")) return { ok: true, status: 200, json: async () => ({ id: "creator-test" }) };
    // The longest matching prefix wins (`.../skill-check-task/<id>` over `.../skill-check`).
    const key = Object.keys(routes)
      .filter((k) => `${init?.method ?? "GET"} ${url}`.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) return { ok: false, status: 404, json: async () => ({ error: "not_stubbed" }) };
    const r = routes[key];
    const { status, body } = typeof r === "function" ? await r(init) : r;
    return { ok: status < 300, status, json: async () => body };
  });
  vi.stubGlobal("fetch", fetchFn);
  return calls;
}

function WizardLocation() {
  const location=useLocation();
  return <output data-testid="wizard-location">{location.pathname+location.search}</output>;
}

function renderWizard(startScopedCreator = false, draftId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AssistantWizard startScopedCreator={startScopedCreator} draftId={draftId} />
        <WizardLocation />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const next = () => fireEvent.click(screen.getByTestId("assistant-wizard-next"));

async function walkToCheck() {
  fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
  fireEvent.click(screen.getByTestId("assistant-wizard-skill-folder-opt"));
  changeMenuOrInput(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "C:\\skills\\content-publisher" } });
  next();
  await screen.findByTestId("assistant-wizard-check-result");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AssistantWizard — scoped Creator startup", () => {
  // @covers FR-01.73
  it("opens a scoped conversation only while the initiating history entry remains current", async () => {
    const history=window.history.state;
    const address=window.location.href;
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    stubFetch({
      "GET /api/org/org-chart": {status:200,body:CHART},
      "POST /api/org/skill-creator": async()=>{await gate;return {status:200,body:{drafts:[],sourceDrafts:true}};},
    });
    const client=renderWizard(true);
    try {
      window.history.replaceState({key:"initiating-entry"},"",address);
      fireEvent.click(screen.getByRole("button",{name:/Create a new skill/}));
      await screen.findByText("Opening a new Creator conversation…");
      // Same address reached by a different history entry is not the original wizard.
      window.history.replaceState({key:"different-entry"},"",address);
      release();
      await waitFor(()=>expect(client.isMutating()).toBe(0));
      expect(screen.getByTestId("wizard-location")).toHaveTextContent(/^\/$/);
      expect(screen.getByRole("heading",{name:"How would you like to start?"})).toBeVisible();
      fireEvent.click(screen.getByRole("button",{name:/Create a new skill/}));
      await waitFor(()=>expect(screen.getByTestId("wizard-location")).toHaveTextContent(/\/org\/new-lead\?draft=/));
    } finally {
      release();
      window.history.replaceState(history,"",address);
    }
  });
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
    changeMenuOrInput(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "C:\\skills\\content-publisher" } });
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
  it("explains an instructions-only draft and keeps existing intent analysis reachable", async () => {
    const calls = stubFetch({
      "GET /api/org/org-chart": { status: 200, body: OWNED_CHART },
      "GET /api/org/assistants/skill-check": { status: 200, body: CHECK },
      "POST /api/org/skill-creator": { status: 200, body: { revision: 0, messages: [], ready: false, costUsd: null } },
    });
    renderWizard();
    await walkToCheck();
    expect(screen.getByRole("button", { name: "Use skill as is" })).toBeEnabled();
    expect(screen.getByText(/Scripts, assets and reference files stay with the original/)).toBeVisible();
    fireEvent.click(screen.getByText("Analyse the existing skill’s intent"));
    expect(screen.getByRole("button", { name: "Create protected Board draft" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Create a new skill from these instructions" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/api/org/skill-creator"))).toBe(true));
    expect(calls.filter((c) => c.url.endsWith("/api/org/skill-creator")).map((c) => JSON.parse(String(c.init?.body)).action)).toEqual(["read"]);
    expect(calls.some((c) => c.url.includes("skill-check-task"))).toBe(false);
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
    changeMenuOrInput(screen.getByTestId("assistant-wizard-output"), { target: { value: "observations" } });
    next();
    changeMenuOrInput(screen.getByTestId("assistant-wizard-name"), { target: { value: "Observer" } });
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
    changeMenuOrInput(screen.getByTestId("assistant-wizard-output"), { target: { value: "observations" } });
    next();
    changeMenuOrInput(screen.getByTestId("assistant-wizard-name"), { target: { value: "Observer" } });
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
    changeMenuOrInput(screen.getByTestId("assistant-wizard-event"), { target: { value: "output_approved|content-planner" } });
    changeMenuOrInput(screen.getByTestId("assistant-wizard-output"), { target: { value: "published post" } });
    next();
    changeMenuOrInput(screen.getByTestId("assistant-wizard-name"), { target: { value: "Content publisher" } });
    next();
    expect(await screen.findByTestId("assistant-wizard-created")).toHaveTextContent("Content publisher is set up");
    const post = calls.find((c) => c.init?.method === "POST" && c.url === "/api/org/assistants");
    const sent = JSON.parse(String(post?.init?.body)) as { id: string; record: Record<string, unknown> };
    expect(sent.id).toBe("content-publisher");
    expect(sent.record).toMatchObject({ stage: "proposes", approver: "you", wake: { event: { type: "output_approved", from: "content-planner" } }, skill: "content-publisher" });
  });

  // @covers FR-01.87
  it("loads shared skill references only on request and creates with the explicitly selected digest", async () => {
    const pin={name:"team/brief",sha256:"b".repeat(64)};
    const calls=stubFetch({
      "GET /api/org/org-chart":{status:200,body:CHART},
      "GET /api/org/assistants/skill-check":{status:200,body:CHECK},
      "GET /api/org/assistants/wake-options":{status:200,body:{options:[]}},
      "POST /api/org/skill-references":{status:200,body:{available:[pin],assigned:[],truncated:false,processOutline:[]}},
      "POST /api/org/assistants":{status:200,body:{id:"content-publisher",name:"Content publisher",stage:"proposes",status:"active"}},
    });
    renderWizard();
    await walkToCheck();next();
    changeMenuOrInput(screen.getByTestId("assistant-wizard-output"),{target:{value:"content plan"}});
    next();
    changeMenuOrInput(screen.getByTestId("assistant-wizard-name"),{target:{value:"Content publisher"}});
    expect(calls.some(call=>call.url==="/api/org/skill-references")).toBe(false);
    const details=screen.getByText("Shared skills (optional)").closest("details")!;
    details.open=true;
    fireEvent(details,new Event("toggle"));
    changeMenuOrInput(await screen.findByLabelText("Add shared skill"),{target:{value:pin.name}});
    fireEvent.click(screen.getByRole("button",{name:"Add reference"}));
    expect(screen.getByText("team/brief",{exact:true})).toBeVisible();
    next();
    await screen.findByTestId("assistant-wizard-created");
    const create=calls.find(call=>call.url==="/api/org/assistants"&&call.init?.method==="POST");
    expect(JSON.parse(String(create?.init?.body)).record.sharedSkills).toEqual([pin]);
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
    changeMenuOrInput(screen.getByTestId("assistant-wizard-output"), { target: { value: "published post" } });
    next();
    changeMenuOrInput(screen.getByTestId("assistant-wizard-name"), { target: { value: "Content publisher" } });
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
it("keeps code optional, preserves the unsent message and requires a fresh decision on conflict", async () => {
  const results = [{ status: 200, body: draft }, { status: 409, body: { error: "conflict" } },
    { status: 200, body: { ...draft, revision: 9 } }, { status: 200, body: { ...draft, folder: "/tmp/brief", revision: 10 } }];
  const calls = stubFetch({ "POST /api/org/skill-creator": () => results.shift()!,
    "GET /api/org/assistants/skill-check": { status: 200, body: CHECK } });
  mockCreatorSocket(() => { throw new Error("No paid turn expected"); });
  renderWizard(); begin();
  const save = await screen.findByRole("button", { name: "Save and check skill" });
  expect(screen.getByText(/input =>/)).not.toBeVisible();
  fireEvent.click(screen.getByText(/Automated step/)); fireEvent.click(screen.getByText("View code"));
  expect(screen.getByText(/input =>/)).toBeVisible();
  const reply = await screen.findByLabelText("Message Claude");
  changeMenuOrInput(reply, { target: { value: "Please revise" } }); expect(save).toBeDisabled();
  changeMenuOrInput(reply, { target: { value: "" } }); await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save); await screen.findByText(/draft changed/); expect(save).toBeDisabled();
  fireEvent.click(creatorButton(/Check again/)); await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save); await screen.findByTestId("assistant-wizard-check-result");
  expect(calls.filter(c => c.url.endsWith("/skill-creator")).map(c => JSON.parse(String(c.init?.body)))).toEqual([
    { action: "read" }, { action: "save", revision: 7 }, { action: "read" }, { action: "save", revision: 9 },
  ]);
});

// @covers FR-01.84
it("keeps the saved skill check blocked until pending setup edits are saved successfully", async () => {
  const draftId = "12345678-1234-4123-8123-123456789abc";
  const stored = {draftId, setupRevision:2, setup:{name:"Original assistant"}};
  let finishRejected!: (value:{status:number;body:unknown}) => void;
  let attempts=0;
  const calls = stubFetch({
    "POST /api/org/skill-creator": init => {
      const request=JSON.parse(String(init?.body));
      if(request.action==="setupRead")return {status:200,body:stored};
      if(request.action==="setupSave"){
        expect(request.draftId).toBe(draftId);
        expect(request.setupRevision).toBe(2);
        if(++attempts===1)return new Promise(resolve=>{finishRejected=resolve;});
        return {status:200,body:{draftId,setupRevision:3,setup:request.setup}};
      }
      return {status:200,body:{...draft,ready:false,folder:"/tmp/brief"}};
    },
    "GET /api/org/assistants/skill-check": {status:200,body:CHECK},
  });
  mockCreatorSocket(()=>{throw new Error("No paid turn expected");});
  renderWizard(false,draftId);
  const name=await screen.findByLabelText("Assistant name");
  await waitFor(()=>expect(name).toHaveValue("Original assistant"));
  const proceed=screen.getByRole("button",{name:"Continue to skill check"});
  await waitFor(()=>expect(proceed).toBeEnabled());
  changeMenuOrInput(name,{target:{value:"Edited assistant"}});
  expect(proceed).toBeDisabled();
  expect(screen.getByText("Save setup above before continuing to the skill check.")).toBeVisible();
  fireEvent.click(proceed);
  expect(screen.queryByTestId("assistant-wizard-check-result")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Save setup"}));
  await screen.findByText("Wait for the setup draft to finish saving.");
  expect(proceed).toBeDisabled();
  finishRejected({status:409,body:{error:"conflict"}});
  await screen.findByText(/Could not save or load the setup/);
  expect(name).toHaveValue("Edited assistant");
  expect(proceed).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Save setup"}));
  await waitFor(()=>expect(proceed).toBeEnabled());
  expect(attempts).toBe(2);
  fireEvent.click(proceed);
  await screen.findByTestId("assistant-wizard-check-result");
  expect(calls.some(call=>call.url.includes("/skill-check"))).toBe(true);
});

// @covers FR-01.84
it("requires an explicit decision before continuing another existing skill draft", async () => {
  const empty = { revision: 8, ready: false, messages: [], costUsd: null };
  const results = [{ ...draft, base: "/skills/older" }, empty];
  const calls = stubFetch({ "POST /api/org/skill-creator": () => ({ status: 200, body: results.shift() }) });
  mockCreatorSocket(() => { throw new Error("No paid turn expected"); });
  renderWizard(); fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
  fireEvent.click(screen.getByTestId("assistant-wizard-skill-folder-opt"));
  changeMenuOrInput(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "/skills/new" } });
  fireEvent.click(creatorButton(/Create a new skill from these instructions/));
  await screen.findByText(/A previous conversation/); expect(screen.queryByText("Save and check skill")).toBeNull();
  fireEvent.click(creatorButton(/Continue previous/)); await screen.findByLabelText("Message Claude");
  expect(creatorButton(/Save and check/)).toBeVisible();
  fireEvent.click(creatorButton(/Start over/)); fireEvent.click(creatorButton(/Cancel/));
  fireEvent.click(creatorButton(/Start over/)); fireEvent.click(creatorButton(/Clear conversation/));
  await waitFor(() => expect(calls.filter(c => c.url.endsWith("/skill-creator/chat")).some(c => JSON.parse(String(c.init?.body)).revision === 8)).toBe(true));
  expect(screen.queryByText("Save and check skill")).toBeNull();
  expect(calls.filter(c => c.url.endsWith("/skill-creator")).map(c => JSON.parse(String(c.init?.body)))).toEqual([{ action: "read" }, { action: "discard", revision: 7 }]);
});

// @covers FR-01.84
it("asks again after reloading a different draft from another tab", async () => {
  const results = [{ status: 200, body: { ...draft, base: "/skills/first" } }, { status: 409, body: { error: "conflict" } },
    { status: 200, body: { ...draft, base: "/skills/second", revision: 12 } }];
  stubFetch({ "POST /api/org/skill-creator": () => results.shift()! });
  mockCreatorSocket(() => { throw new Error("No paid turn expected"); });
  renderWizard(); fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
  fireEvent.click(screen.getByTestId("assistant-wizard-skill-folder-opt"));
  changeMenuOrInput(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "/skills/new" } });
  fireEvent.click(creatorButton(/Create a new skill from these instructions/));
  fireEvent.click(await screen.findByText("Continue previous conversation"));
  await waitFor(() => expect(creatorButton(/Save and check/)).toBeEnabled());
  fireEvent.click(creatorButton(/Save and check/)); fireEvent.click(await screen.findByText("Check again"));
  await waitFor(() => expect(creatorButton(/Continue previous/)).toBeVisible());
  expect(screen.queryByText("Save and check skill")).toBeNull();
});

// @covers FR-01.84
it("tracks native replies and refreshes the actual skill overview after each settled turn", async () => {
  const next = { ...draft, revision:8, plan:{ ...draft.plan, intent:"Review new issues", capabilities:["Check priority"] } };
  let current = draft;
  const sent: string[] = [];
  stubFetch({ "POST /api/org/skill-creator": () => ({ status:200, body:current }) });
  mockCreatorSocket(frame => { sent.push(frame.text); current = sent.length === 1 ? next : { ...next, revision:9 }; });
  renderWizard(); begin();
  const overview = await screen.findByRole("complementary", { name: "Skill overview" });
  await waitFor(() => expect(overview).toHaveTextContent("List changes"));
  const field = await screen.findByLabelText("Message Claude");
  changeMenuOrInput(field, { target: { value:"Review issues instead" } });
  await waitFor(() => expect(creatorButton(/^Send$/)).toBeEnabled());
  fireEvent.click(creatorButton(/^Send$/));
  await waitFor(() => expect(overview).toHaveTextContent("Check priority"));
  expect(overview).not.toHaveTextContent("List changes");
  expect(sent).toEqual(["Review issues instead"]);
});

// @covers FR-01.84
it.each([false, true])("discards the saved scope without erasing another selection's unsent input (resume first: %s)", async resumeFirst => {
  const a = creatorDraftScope("/skills/older");
  const b = creatorDraftScope("/skills/new");
  storeCreatorUnsent(a, "Older unsent text"); markCreatorAttachment(a, true);
  storeCreatorUnsent(b, "New unsent text"); markCreatorAttachment(b, true);
  const empty = { revision: 8, ready: false, messages: [], costUsd: null };
  const replies = [{ ...draft, base: "/skills/older" }, empty];
  stubFetch({ "POST /api/org/skill-creator": () => ({ status: 200, body: replies.shift() }) });
  mockCreatorSocket(() => { throw new Error("No paid turn expected"); });
  try {
    renderWizard(); fireEvent.click(screen.getByTestId("assistant-wizard-existing"));
    fireEvent.click(screen.getByTestId("assistant-wizard-skill-folder-opt"));
    changeMenuOrInput(screen.getByTestId("assistant-wizard-skill-folder"), { target: { value: "/skills/new" } });
    fireEvent.click(creatorButton(/Create a new skill from these instructions/));
    await screen.findByText(/A previous conversation/);
    if (resumeFirst) {
      fireEvent.click(creatorButton(/Continue previous/));
      expect(await screen.findByLabelText("Message Claude")).toHaveValue("Older unsent text");
      expect(readCreatorUnsent(b).text).toBe("New unsent text"); expect(pendingCreatorAttachment(b)).toBe(true);
    }
    fireEvent.click(creatorButton(/Start over/)); fireEvent.click(creatorButton(/Clear conversation/));
    await waitFor(() => expect(screen.getByLabelText("Message Claude")).toHaveValue("New unsent text"));
    expect(readCreatorUnsent(a).text).toBe(""); expect(pendingCreatorAttachment(a)).toBe(false);
    expect(readCreatorUnsent(b).text).toBe("New unsent text"); expect(pendingCreatorAttachment(b)).toBe(true);
    expect(screen.getByText(/An attachment was selected before you left/)).toBeVisible();
  } finally {
    storeCreatorUnsent(a, ""); markCreatorAttachment(a, false);
    storeCreatorUnsent(b, ""); markCreatorAttachment(b, false);
  }
});
