import { changeMenuOrInput } from "../../../test/changeMenuOrInput";
// @covers FR-01.83
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SkillConsolidation } from "./SkillConsolidation";

const token = "a".repeat(64);
const one = { decision: "learning.decision-first", hash: "b".repeat(16), text: "Lead with the weekly decision." };
const two = { decision: "learning.decision-exception", hash: "c".repeat(16), text: "When no decision exists, highlight the question." };
const button = (name: string) => screen.getByRole("button", { name });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function fixture(respond: (request: Record<string, unknown>) => Response) {
  const calls: Record<string, unknown>[] = [];
  const base = { skill: "studio", affected: ["planner"] };
  const reply = (view: Record<string, unknown>, scope = "personal") => Response.json({
    ...base, affected: scope === "personal" ? base.affected : ["planner", "writer"],
    consolidation: { scope, available: [], active: [], ...view },
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/org-chart")) return Response.json({ leads: {
      planner: { name: "Studio planner" }, writer: { name: "Studio writer" },
    } });
    expect(url).toBe("/api/org/leads/planner/skill/evolve");
    const request = JSON.parse(String(init.body));
    calls.push(request);
    return respond(request);
  }));
  render(<QueryClientProvider client={new QueryClient()}>
    <SkillConsolidation id="planner" skill="studio" />
  </QueryClientProvider>);
  return { calls, reply };
}

it("combines a paged selection only after an explicit request and requires review before activation", async () => {
  const { calls, reply } = fixture((request) => {
    if (request.action === "consolidation-status") return request.after
      ? reply({ available: [two] }) : reply({ available: [one], next: one.decision });
    if (request.action === "consolidation-prepare") return reply({ draft: { token, outstanding: [], audit: "Reviewed.",
      rules: [{ instruction: "Lead with the decision or open question.", decisions: [one.decision, two.decision],
        examples: [{ decision: one.decision, situation: "A date was agreed.", expected: "Start with the date." },
          { decision: two.decision, situation: "The date remains open.", expected: "Start with the question." }],
        step: { name: "label", code: "(input) => input.trim()", tests: [{ input: " A ", expected: "A" }] },
      }],
    } });
    return reply({ active: [{ token, valid: true, rules: 1, unavailable: [] }] });
  });
  fireEvent.click(button("Improve from confirmed learnings"));
  expect(calls).toEqual([]);
  fireEvent.click(button("Find confirmed learnings"));
  fireEvent.click(await screen.findByRole("checkbox", { name: one.text }));
  fireEvent.click(button("More learnings"));
  const second = await screen.findByRole("checkbox", { name: two.text });
  fireEvent.click(second);
  fireEvent.click(second);
  fireEvent.click(second);
  expect(await screen.findByText(/2 selected/)).toBeVisible();
  fireEvent.click(button("Prepare suggestion"));
  expect(await screen.findByText("Lead with the decision or open question.")).toBeVisible();
  expect(button("Use this guidance")).toBeDisabled();
  fireEvent.click(screen.getByText("View step and exact tests"));
  expect(screen.getByText("(input) => input.trim()")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: /I reviewed each example/ }));
  fireEvent.click(button("Use this guidance"));
  expect(await screen.findByText("Reviewed changes recorded: 1")).toBeVisible();
  expect(calls.at(-1)).toEqual({ action: "consolidation-activate", scope: "personal", token, reviewed: true });
  expect(calls[2]).toEqual({ action: "consolidation-prepare", scope: "personal", lessons: [
    { decision: one.decision, hash: one.hash }, { decision: two.decision, hash: two.hash },
  ] });
});

it("names shared owners, blocks an unresolved suggestion and can retire one previously applied rule", async () => {
  let reads = 0;
  const { calls, reply } = fixture((request) => {
    const active = [{ token, valid: false, rules: 1, unavailable: [{ index: 0, decisions: [one.decision] }] }];
    if (request.action === "consolidation-status") return reply(reads++ === 0 ? { available: [one] } : { active }, "shared");
    if (request.action === "consolidation-prepare") return reply({ active, draft: {
      token, rules: [], outstanding: [{ reason: "Choose which case is exceptional.", kind: "conflict", decisions: [one.decision, two.decision] }],
    } }, "shared");
    if (request.action === "consolidation-retire") return reply({ active: [{ token, valid: true, rules: 0, unavailable: [] }] }, "shared");
    return reply({}, "shared");
  });
  fireEvent.click(button("Improve from confirmed learnings"));
  changeMenuOrInput(screen.getByRole("button", { name: "Who will use this guidance?" }), { target: { value: "shared" } });
  fireEvent.click(button("Find confirmed learnings"));
  expect(await screen.findByText("Studio planner, Studio writer")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: one.text }));
  fireEvent.click(button("Prepare suggestion"));
  expect(await screen.findByText("Choose which case is exceptional.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Use this guidance" })).toBeNull();
  fireEvent.click(button("Check again"));
  fireEvent.click(await screen.findByRole("button", { name: "Remove unavailable guidance" }));
  fireEvent.click(button("Confirm removal"));
  expect(await screen.findByText("Reviewed changes recorded: 0")).toBeVisible();
  expect(calls.at(-1)).toMatchObject({ action: "consolidation-retire", scope: "shared", token, rule: 0, reviewed: true });
  fireEvent.click(button("Undo latest activation"));
  fireEvent.click(button("Confirm undo"));
  expect(await screen.findByText(/No confirmed learnings|Applies to/)).toBeVisible();
  expect(calls.at(-1)).toEqual({ action: "consolidation-rollback", scope: "shared", token });
});

it("reports a missing backend capability and leaves the dialog closable", async () => {
  const { calls } = fixture(() => Response.json({ error: "skill_evolution_unavailable" }, { status: 503 }));
  fireEvent.click(button("Improve from confirmed learnings"));
  fireEvent.click(button("Find confirmed learnings"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Update Leadwright");
  expect(calls).toHaveLength(1);
  fireEvent.click(screen.getAllByRole("button", { name: /^Close$/ }).at(-1)!);
  expect(screen.queryByTestId("skill-consolidation")).toBeNull();
});
