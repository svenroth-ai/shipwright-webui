/*
 * AssistantPage.edit.skillfix.test.tsx - skillfix cases of AssistantPage.edit.test (split out to keep each file under 300 lines; pure move).
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/externalApi";
import { overview, view, stubFetch, posts, setup, renderPage } from "./AssistantPage.edit.fixtures";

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

describe("AssistantPage — the skill Edit (WU 9B, AS-14: a skill change always goes through the skill check)", () => {
  // @covers FR-01.71
  it("cannot save another skill before its check's result is shown; then saves exactly the skill the check reported", async () => {
    setup();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const calls = stubFetch({
      "GET /api/org/assistants/skill-check": async () => {
        await gate;
        return { status: 200, body: { skill: "content-writer", durationMs: 10, intent: { purpose: "Writes posts.", capabilities: [], scenarios: [], nonGoals: [] }, underControl: true, changedSinceControl: false } };
      },
      "POST /api/org/leads/planner/settings/skill": { status: 200, body: { id: "planner", rev: 5, changed: true } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(await screen.findByTestId("assistant-skill-edit"));
    const dialog = await screen.findByTestId("assistant-edit-dialog-skill");
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    fireEvent.click((await within(dialog).findAllByTestId("assistant-wizard-skill-opt"))[0]);
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    expect(within(dialog).getByTestId("assistant-skill-check-needed")).toHaveTextContent("always goes through the skill check");
    fireEvent.click(within(dialog).getByTestId("assistant-skill-check-run"));
    expect(await within(dialog).findByTestId("assistant-skill-check-pending")).toBeTruthy();
    expect(within(dialog).getByTestId("assistant-edit-save")).toBeDisabled();
    release();
    expect(await within(dialog).findByTestId("assistant-skill-check-result")).toHaveTextContent("Writes posts.");
    const save = within(dialog).getByTestId("assistant-edit-save");
    expect(save).toHaveTextContent("Use /content-writer");
    fireEvent.click(save);
    await waitFor(() => expect(posts(calls).length > 0).toBe(true));
    expect(posts(calls)[0]?.body).toEqual({ rev: 4, change: { skill: "content-writer" } });
    expect(calls.find((c) => c.url.includes("skill-check?"))?.url).toContain("target=writer");
  });

  // @covers FR-01.71
  it("reopening the skill Edit and checking the same skill again runs the check again, never a cached result", async () => {
    setup();
    const calls = stubFetch({
      "GET /api/org/assistants/skill-check": { status: 200, body: { skill: "content-writer", durationMs: 10, intent: { purpose: "Writes posts.", capabilities: [], scenarios: [], nonGoals: [] }, underControl: true, changedSinceControl: false } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    const checkOnce = async () => {
      fireEvent.click(await screen.findByTestId("assistant-skill-edit"));
      const dialog = await screen.findByTestId("assistant-edit-dialog-skill");
      fireEvent.click((await within(dialog).findAllByTestId("assistant-wizard-skill-opt"))[0]);
      fireEvent.click(within(dialog).getByTestId("assistant-skill-check-run"));
      await within(dialog).findByTestId("assistant-skill-check-result");
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(screen.queryByTestId("assistant-edit-dialog-skill")).toBeNull());
    };
    await checkOnce();
    await checkOnce();
    expect(calls.filter((c) => c.url.includes("/skill-check?"))).toHaveLength(2);
  });

  // @covers FR-01.71
  it("runs the skill check's model step for this assistant from the job Edit, and reopening the dialog does not offer a second task", async () => {
    setup();
    const calls = stubFetch({ "POST /api/org/assistants/skill-check-task": { status: 200, body: { taskId: "0b3c9a8e-0000-4000-8000-000000000001", skill: "content-planner", assistant: "planner" } } });
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(await screen.findByTestId("assistant-skill-edit"));
    fireEvent.click(await screen.findByTestId("assistant-skill-model-step"));
    expect(await screen.findByTestId("assistant-skill-model-step-created")).toHaveTextContent("on the board");
    expect(posts(calls)[0].body).toEqual({ skill: "planner" });
    fireEvent.keyDown(screen.getByTestId("assistant-edit-dialog-skill"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("assistant-edit-dialog-skill")).toBeNull());
    fireEvent.click(screen.getByTestId("assistant-skill-edit"));
    expect(await screen.findByTestId("assistant-skill-model-step-created")).toBeTruthy();
    expect(screen.queryByTestId("assistant-skill-model-step")).toBeNull();
    expect(posts(calls)).toHaveLength(1);
  });
});

describe("AssistantPage — the control hint's Fix (WU 9B)", () => {
  // @covers FR-01.71
  it("Fix creates a skill-check task with control on for this assistant and says it is on the board", async () => {
    setup(view(), false);
    const calls = stubFetch({ "POST /api/org/assistants/skill-check-task": { status: 200, body: { taskId: "0b3c9a8e-0000-4000-8000-000000000001", skill: "content-planner", assistant: "planner" } } });
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(await screen.findByTestId("assistant-control-fix"));
    expect(await screen.findByTestId("assistant-control-fix-created")).toHaveTextContent("with control on is on the board");
    expect(posts(calls)[0].body).toEqual({ skill: "planner", control: true });
    expect(posts(calls)[0].headers["x-shipwright-client"]).toBe("wizard");
  });

  // @covers FR-01.71
  it("a Fix whose outcome is unknown stays disabled and points to the board", async () => {
    setup(view(), false);
    const calls = stubFetch({ "POST /api/org/assistants/skill-check-task": { status: 502, body: { error: "leadwright_transport_failed", outcomeUnknown: true } } });
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(await screen.findByTestId("assistant-control-fix"));
    expect(await screen.findByTestId("assistant-control-fix-error")).toHaveTextContent("Look for the task on the board");
    expect(screen.getByTestId("assistant-control-fix")).toBeDisabled();
    expect(posts(calls)).toHaveLength(1);
  });

  // @covers FR-01.71
  it("a Fix whose request never got an answer counts as unknown: disabled, pointing to the board", async () => {
    setup(view(), false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    fireEvent.click(await screen.findByTestId("assistant-control-fix"));
    expect(await screen.findByTestId("assistant-control-fix-error")).toHaveTextContent("not known whether this was applied. Look for the task on the board");
    expect(screen.getByTestId("assistant-control-fix")).toBeDisabled();
  });

  // @covers FR-01.71
  it("without control checks set up in Leadwright, Fix is not offered and the page says why", async () => {
    setup();
    overview.mockRejectedValue(new ApiError("leadwright_failed", 502, { reason: "skill-check-root-unset" }));
    renderPage();
    fireEvent.click(await screen.findByRole("radio",{name:"Settings"}));
    expect(await screen.findByText(/The Skill Checker is unavailable/)).toHaveTextContent("Check its installation in Settings.");
    expect(screen.queryByTestId("assistant-control-fix")).toBeNull();
  });
});
