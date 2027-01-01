import { changeMenuOrInput } from "../test/changeMenuOrInput";
/*
 * AssistantPage.edit.test.tsx — the assistant page's Edit dialogs, the
 * direct stage switch and the control Fix (assistant-sessions WU 9B, AS-14,
 * AS-9) in jsdom: the page's reads are mocked, every write goes through a
 * stubbed fetch, so the request the server would get is asserted as sent.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { page, view, Reply, stubFetch, posts, setup, renderPage } from "./AssistantPage.edit.fixtures";

vi.mock("../lib/orgApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/orgApi")>();
  return { ...actual, fetchOrgChart: vi.fn(), fetchLeadsRoster: vi.fn(), fetchLeadLearnings: vi.fn() };
});
vi.mock("../lib/learningsApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/learningsApi")>();
  return { ...actual, fetchLearningList: vi.fn(), reconcileLearnings: vi.fn().mockResolvedValue({ promoted: 0, pending: 0, tooLong: 0 }) };
});
vi.mock("../lib/assistantApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/assistantApi")>();
  return { ...actual, fetchAssistantPage: vi.fn(), fetchAssistantSkillText: vi.fn(), fetchAssistantControl: vi.fn(), fetchAssistantSkillOverview: vi.fn() };
});

describe("AssistantPage — Edit dialogs (WU 9B, AS-14)", () => {
  // @covers FR-01.71
  it("a wake change another writer beat shows 412 and the assistant as it is now; nothing typed is written, and Start again reloads from it", async () => {
    setup();
    const calls = stubFetch({
      "GET /api/org/assistants/wake-options": { status: 200, body: { options: [{ type: "task_done", from: null, label: "A task is done", sourceStatus: null }] } },
      "POST /api/org/leads/planner/settings/wake-output": {
        status: 412,
        body: {
          error: "conflict",
          current: { rev: 6, skill: "content-planner", stage: "acts", status: "active", wakeSchedule: "0 9 * * *", wakeEvent: null, wakeFrom: null, output: "weekly plan", approver: "you", readRoots: [], writeRoots: [], budgetUsd: null },
        },
      },
    });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-edit-wakes"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-wake-output");
    expect(within(dialog).getByTestId("assistant-wizard-output")).toHaveValue("content plan");
    fireEvent.click(within(dialog).getByTestId("assistant-wizard-wake-event"));
    await waitFor(() => expect(within(dialog).getByTestId("assistant-wizard-event")).not.toBeDisabled());
    changeMenuOrInput(within(dialog).getByTestId("assistant-wizard-event"), { target: { value: "task_done|" } });
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    const conflict = await within(dialog).findByTestId("assistant-edit-conflict");
    expect(conflict).toHaveTextContent("412");
    expect(conflict).toHaveTextContent("Nothing you entered was saved");
    const state = within(conflict).getByTestId("assistant-edit-conflict-state");
    expect(state).toHaveTextContent("On a schedule (0 9 * * *)");
    expect(state).toHaveTextContent("weekly plan");
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    const post = posts(calls)[0]!;
    expect(post.url).toBe("/api/org/leads/planner/settings/wake-output");
    expect(post.body).toEqual({ rev: 4, change: { wake: { event: { type: "task_done" } }, outputName: "content plan" } });
    // The picker for an existing assistant is its own (`wake options <id>`), never the new-assistant one.
    expect(calls.find((c) => c.url.startsWith("/api/org/assistants/wake-options"))?.url).toBe("/api/org/assistants/wake-options?for=planner");
    fireEvent.click(within(dialog).getByTestId("assistant-edit-restart"));
    expect(within(dialog).queryByTestId("assistant-edit-conflict")).toBeNull();
    expect(within(dialog).getByTestId("assistant-wizard-output")).toHaveValue("weekly plan");
    expect(within(dialog).getByTestId("assistant-wizard-schedule")).toHaveValue("current");
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    await waitFor(() => expect(posts(calls)).toHaveLength(2));
    expect(posts(calls)[1].body).toEqual({ rev: 6, change: { wake: { schedule: "0 9 * * *" }, outputName: "weekly plan" } });
  });

  // @covers FR-01.71
  it.each([{ value: "", usd: null }, { value: "0", usd: 0 }])("saves $value as $usd, closes and reloads the assistant", async ({ value, usd }) => {
    setup();
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/budget": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-edit-budget"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-budget");
    changeMenuOrInput(within(dialog).getByTestId("assistant-wizard-budget"), { target: { value: "-1" } });
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    expect(within(dialog).getByTestId("assistant-edit-blocker")).toHaveTextContent("zero or greater");
    changeMenuOrInput(within(dialog).getByTestId("assistant-wizard-budget"), { target: { value } });
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    await waitFor(() => expect(screen.queryByTestId("assistant-edit-dialog-budget")).toBeNull());
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { usd } });
    await waitFor(() => expect(page.mock.calls.length).toBeGreaterThanOrEqual(2));
    // A dialog without a wake picker spawns no `wake options` (code review).
    expect(calls.some((c) => c.url.includes("wake-options"))).toBe(false);
  });

  // @covers FR-01.71
  it("replaces a saved older model only when the operator chooses Sonnet 5.5", async () => {
    setup();
    page.mockResolvedValue(view({ budgetModel: "claude-sonnet-4-6" }));
    const calls = stubFetch({ "GET /api/org/assistants/model-catalogue": {status: 200, body: {models:["claude-sonnet-5-5", "claude-haiku-5-5"], pricedModels:["claude-sonnet-5-5", "claude-haiku-5-5"]}}, "POST /api/org/leads/planner/settings/budget": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-edit-budget"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-budget");
    const model = within(dialog).getByLabelText("Assistant model");
    expect(model).toHaveTextContent("Sonnet 4.6");
    await waitFor(() => expect(model).not.toBeDisabled());
    fireEvent.click(model);
    expect(await screen.findByRole("menuitemradio", {name: /Sonnet 4.6.*saved/})).toBeVisible();
    expect(screen.getByRole("menuitemradio", {name: "Sonnet 5.5"})).toBeVisible();
    fireEvent.keyDown(screen.getByRole("menu"), {key:"Escape"});
    changeMenuOrInput(within(dialog).getByTestId("assistant-wizard-budget"), { target: { value: "150" } });
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    fireEvent.click(model);
    fireEvent.click(await screen.findByRole("menuitemradio", {name:"Sonnet 5.5"}));
    fireEvent.click(within(dialog).getByLabelText("Learning model"));
    fireEvent.click(await screen.findByRole("menuitemradio", {name:"Haiku 5.5"}));
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    await waitFor(() => expect(posts(calls)[0]?.body).toEqual({ rev: 4, change: { usd: 150, launchModel: "claude-sonnet-5-5", learningModel: "claude-haiku-5-5" } }));
  });

  // @covers FR-01.71
  it("the approver Edit offers you or the assistant it reports to, and sends that assistant's id", async () => {
    setup();
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/approver": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-edit-approved-by"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-approver");
    const select = within(dialog).getByTestId("assistant-wizard-approver");
    fireEvent.click(select);
    expect(screen.getByRole("menuitemradio",{name:"Head of content, the assistant above it"})).toBeTruthy();
    changeMenuOrInput(select, { target: { value: "superior" } });
    fireEvent.click(within(dialog).getByTestId("assistant-edit-save"));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { approver: "boss" } });
  });

  // @covers FR-01.71
  it("the stage switches directly on its row with the page's rev (raising it asks once first); a lost race says 412", async () => {
    setup();
    let reply: Reply = { status: 200, body: { id: "planner", rev: 5, changed: true } };
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/stage": () => reply });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-stage-acts"));
    expect(screen.getByTestId("assistant-stage-confirm")).toHaveTextContent("act on its own");
    fireEvent.click(screen.getByTestId("assistant-stage-confirm-no"));
    expect(screen.queryByTestId("assistant-stage-confirm")).toBeNull();
    expect(posts(calls)).toHaveLength(0);
    fireEvent.click(screen.getByTestId("assistant-stage-acts"));
    fireEvent.click(screen.getByTestId("assistant-stage-confirm-yes"));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { stage: "acts" } });
    reply = { status: 412, body: { error: "conflict", current: null } };
    fireEvent.click(screen.getByTestId("assistant-stage-watches"));
    expect(await screen.findByTestId("assistant-stage-error")).toHaveTextContent("412");
  });

  // @covers FR-01.71
  it("status changes on its row (mockup 07): Make inactive is one click; Archive asks once and then leaves for the Org page", async () => {
    setup();
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/status": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-status-deactivate"));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { status: "inactive" } });
    fireEvent.click(screen.getByTestId("assistant-status-archive"));
    expect(screen.getByTestId("assistant-status-archive-confirm")).toHaveTextContent("Restore is on the Org page");
    fireEvent.click(screen.getByTestId("assistant-status-archive-no"));
    expect(posts(calls)).toHaveLength(1);
    fireEvent.click(screen.getByTestId("assistant-status-archive"));
    fireEvent.click(screen.getByTestId("assistant-status-archive-yes"));
    expect(await screen.findByTestId("org-page")).toBeTruthy();
    expect(posts(calls)[1].body).toEqual({ rev: 4, change: { status: "archived" } });
  });

  // @covers FR-01.71
  it("an inactive assistant offers Make active", async () => {
    setup(view({ status: "inactive" }));
    const calls = stubFetch({ "POST /api/org/leads/planner/settings/status": { status: 200, body: { id: "planner", rev: 5, changed: true } } });
    renderPage();
    fireEvent.click(await screen.findByTestId("assistant-status-activate"));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].body).toEqual({ rev: 4, change: { status: "active" } });
  });
});
