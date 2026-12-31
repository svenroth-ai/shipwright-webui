import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { AssistantSkillOverview } from "./AssistantSkillOverview";

function show(responses: Response[]) {
  const fetcher = vi.fn(async () => {
    const response = responses.shift();
    if (!response) throw new Error("Unexpected request");
    return response;
  });
  vi.stubGlobal("fetch", fetcher);
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><AssistantSkillOverview id="planner" skill="studio" /></MemoryRouter>
  </QueryClientProvider>);
  return fetcher;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const intent = { purpose: "", source: "written", confirmed: false, capabilities: [],
  scenarios: [{ id: "SCN-1", text: "A new release arrives." }], nonGoals: [] };
const url = "/api/org/leads/planner";

// @covers FR-01.71
it("uses the older control route only after a click when the overview command is unavailable", async () => {
  const calls = show([Response.json({ error: "leadwright_usage" }, { status: 500 }),
    Response.json({ underControl: false, changedSinceControl: false })]);
  expect(await screen.findByText("This Leadwright installation cannot show the skill overview.")).toBeVisible();
  expect(calls.mock.calls).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Check against baseline" }));
  expect(await screen.findByText("The check found no approved baseline.")).toBeVisible();
  expect(calls).toHaveBeenLastCalledWith(url + "/control-status?skill=studio", { cache: "no-store" });
});

// @covers FR-01.71
it("offers no checks with a missing checker and discards a mismatched reply after retry", async () => {
  const calls = show([Response.json({ error: "leadwright_failed", reason: "skill-check-root-unusable" }, { status: 502 }),
    Response.json({ skill: "wrong-skill", baseline: "present", intent: { ...intent, purpose: "Wrong purpose" } })]);
  expect(await screen.findByText(/The Skill Checker is unavailable/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Check against baseline" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Refresh overview" }));
  expect(await screen.findByText("The assigned skill changed. Reload the assistant page.")).toBeVisible();
  expect(screen.queryByText("Wrong purpose")).toBeNull();
  expect(calls.mock.calls).toHaveLength(2);
});

// @covers FR-01.71
it("keeps unknown distinct from absence and can report a failed explicit check", async () => {
  const calls = show([Response.json({ skill: "studio", baseline: "unknown", intent }),
    Response.json({ error: "leadwright_busy" }, { status: 429 })]);
  expect(await screen.findByText("Approved baseline status is unavailable.")).toBeVisible();
  expect(screen.getByRole("link",{name:"Review whole skill"})).toHaveAttribute("href",expect.stringMatching(/^\/org\/assistants\/planner\/creator\/[^?]+\?mode=maintenance$/));
  expect(screen.getByText("No purpose described yet.")).toBeVisible();
  expect(screen.getByText("Written intent awaiting confirmation")).toBeVisible();
  expect(screen.getByText("Examples", { selector: "summary" })).toBeVisible();
  expect(calls).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Check against baseline" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("The baseline check could not finish."));
});
