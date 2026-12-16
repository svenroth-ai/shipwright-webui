import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SkillEvolutionButton } from "./SkillEvolution";

const line = 1;
const hash = "a".repeat(16);
const token = "b".repeat(64);
const version = { token, title: "Keep reports clear", summary: "Explain the next action.",
  changes: [{ path: "SKILL.md", before: "# Original", after: "<script>draft</script>" }],
  checks: ["Skill check passed"], examples: [{ input: "Report", expected: "Next action" }], line, hash };
const base = { skill: "studio", affected: ["planner"] };
const button = (name: string) => screen.getByRole("button", { name });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function fixture(responses: Response[], learning = false) {
  const calls: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/org-chart")) return Response.json({ leads: { planner: { name: "Studio planner" } } });
    expect(url).toBe("/api/org/leads/planner/skill/evolve");
    calls.push(JSON.parse(String(init.body)));
    return responses.shift() ?? Response.json({ error: "unexpected" }, { status: 500 });
  }));
  render(<QueryClientProvider client={new QueryClient()}>
    <SkillEvolutionButton id="planner" skill="studio" learning={learning ? { line, hash } : undefined} />
  </QueryClientProvider>);
  return calls;
}

// @covers FR-01.83
it("requires explicit budget consent and shared confirmation even with only one assistant", async () => {
  const calls = fixture([Response.json({ ...base, draft: version }), Response.json({ ...base, current: version })], true);
  fireEvent.click(button("Prepare skill change"));
  expect(await screen.findByText(/up to USD 0.50/)).toBeVisible();
  expect(screen.getByText(/A new draft replaces the earlier draft/)).toBeVisible();
  expect(calls).toEqual([]);
  fireEvent.click(button("Prepare draft"));
  expect(await screen.findByText("Explain the next action.")).toBeVisible();
  expect(screen.getByText(/Anyone outside this organization/)).toBeVisible();
  expect(screen.getByText("Studio planner", { exact: false })).toBeVisible();
  expect(screen.getByText("<script>draft</script>")).not.toBeVisible();
  fireEvent.click(screen.getByText("Compare SKILL.md"));
  expect(screen.getByText("<script>draft</script>")).toBeVisible();
  expect(document.querySelector("script")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Review activation" }));
  let confirmation = await screen.findByTestId("skill-evolution-confirm");
  expect(confirmation).toHaveTextContent("Studio planner");
  fireEvent.click(within(confirmation).getByRole("button", { name: "Cancel" }));
  expect(calls).toEqual([{ action: "prepare", line, hash }]);
  fireEvent.click(button("Review activation"));
  confirmation = await screen.findByTestId("skill-evolution-confirm");
  fireEvent.click(within(confirmation).getByRole("button", { name: "Activate skill" }));
  expect(await screen.findByText("Skill version activated.")).toBeVisible();
  expect(calls).toEqual([{ action: "prepare", line, hash }, { action: "activate", token }]);
});

// @covers FR-01.83
it("loads installed status independently and requires a new read after a rollback conflict", async () => {
  const calls = fixture([Response.json({ ...base, current: version }),
    Response.json({ error: "conflict" }, { status: 412 }), Response.json({ ...base, current: version }), Response.json(base)]);
  fireEvent.click(button("Skill versions"));
  fireEvent.click(await screen.findByRole("button", { name: "Load current versions" }));
  expect(await screen.findByText(/Only this activation can be rolled back/)).toBeVisible();
  const rollback = await screen.findByRole("button", { name: "Review rollback" });
  fireEvent.click(rollback);
  fireEvent.click(within(await screen.findByTestId("skill-evolution-confirm")).getByRole("button", { name: "Roll back skill" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Load the current versions");
  expect(screen.queryByRole("button", { name: "Review rollback" })).toBeNull();
  fireEvent.click(button("Load current versions"));
  fireEvent.click(await screen.findByRole("button", { name: "Review rollback" }));
  fireEvent.click(within(await screen.findByTestId("skill-evolution-confirm")).getByRole("button", { name: "Roll back skill" }));
  expect(await screen.findByText("Previous skill version restored.")).toBeVisible();
  expect(calls).toEqual([{ action: "status" }, { action: "rollback", token }, { action: "status" }, { action: "rollback", token }]);
});
