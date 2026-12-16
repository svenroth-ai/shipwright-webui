import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { ImprovementRequest, ImprovementView } from "../../../lib/skillImprovementApi";
import { LearningImprovement, SkillImprovements } from "./SkillImprovement";

const hash = "a".repeat(16);
const token = "imp-" + "b".repeat(32);
const chart = { version: 1, po: "you", leads: {
  planner: { name: "Studio planner", skill: "studio" }, writer: { name: "Studio writer", skill: "studio" },
} };
const view = (scope: "shared" | "personal", active = false): ImprovementView => {
  const affected = scope === "personal" ? ["planner"] : ["planner", "writer"];
  return {
    skill: "studio", affected, suggestions: active ? [] : [{
      kind: "code", title: "Keep submitted replies short", change: "Output must be at most 120 words.",
      reason: "The submission has countable text.", source: "skill", line: 3, hash, scope, token,
    }],
    active: active ? [{ title: "Keep submitted replies short", scope, token, affected, drift: ["skill-edited"] }] : [],
  };
};

function mount(respond: (request: ImprovementRequest) => Response, learning = false) {
  const client = new QueryClient();
  const calls: ImprovementRequest[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/org-chart")) return Response.json(chart);
    expect(url).toBe("/api/org/leads/planner/skill/improve");
    const request = JSON.parse(String(init?.body)) as ImprovementRequest;
    calls.push(request);
    return respond(request);
  }));
  render(<QueryClientProvider client={client}>
    {learning ? <LearningImprovement id="planner" line={7} hash={hash} />
      : <SkillImprovements id="planner" initiallyOpen={false} />}
  </QueryClientProvider>);
  return calls;
}

const button = (name: string) => screen.getByRole("button", { name });
const open = () => fireEvent.click(button("Explore skill improvements"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// @covers FR-01.83
it("previews only on request, applies personally, and confirms undo of a drifted check", async () => {
  let active = false;
  const calls = mount((request) => {
    if (request.action === "apply") active = true;
    if (request.action === "undo") active = false;
    return Response.json(request.action === "undo" ? { ...view("personal", false), affected: [], suggestions: [] } : view("personal", active));
  });
  expect(calls).toEqual([]);
  open();
  expect(await screen.findByText("Output must be at most 120 words.")).toBeVisible();
  expect(screen.getByText("Checks submissions made through Leadwright.")).toBeVisible();
  fireEvent.click(button("Apply to this assistant"));
  expect(await screen.findByText("Improvement applied.")).toBeVisible();
  expect(screen.getByText("The skill text changed.")).toBeVisible();
  await waitFor(() => expect(button("Undo")).toBeEnabled());
  fireEvent.click(button("Undo"));
  const dialog = await screen.findByTestId("skill-improvement-confirm");
  expect(dialog).toHaveTextContent("Studio planner");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(calls.filter((request) => request.action === "undo")).toEqual([]);
  fireEvent.click(button("Undo"));
  fireEvent.click(within(await screen.findByTestId("skill-improvement-confirm")).getByRole("button", { name: "Undo improvement" }));
  expect(await screen.findByText("Improvement undone.")).toBeVisible();
  expect(calls.filter((request) => request.action === "apply" || request.action === "undo")).toEqual([
    { action: "apply", source: "skill", scope: "personal", line: 3, hash, token }, { action: "undo", scope: "personal", token },
  ]);
});

// @covers FR-01.83
it("names every shared owner, stops on a stale token, and reads current status before offering a new decision", async () => {
  let retry = false;
  const calls = mount((request) => {
    if (request.action === "apply" && !retry) {
      retry = true;
      return Response.json({ error: "conflict" }, { status: 412 });
    }
    if (request.action === "status") return Response.json({ ...view("shared"), affected: [], suggestions: [] });
    return Response.json(view(request.scope ?? "personal", request.action === "apply"));
  });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Preview shared option" }));
  const review = await screen.findByRole("button", { name: "Review shared change" });
  fireEvent.click(review);
  const dialog = await screen.findByTestId("skill-improvement-confirm");
  expect(dialog).toHaveTextContent("Studio planner, Studio writer");
  expect(calls.every((request) => request.action === "preview")).toBe(true);
  fireEvent.click(within(dialog).getByRole("button", { name: "Apply shared improvement" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Read a fresh preview");
  expect(review).toBeDisabled();
  fireEvent.click(button("Check current improvements"));
  await waitFor(() => expect(review).toBeEnabled());
  expect(calls.some((request) => request.action === "status")).toBe(true);
  fireEvent.click(review);
  fireEvent.click(within(await screen.findByTestId("skill-improvement-confirm")).getByRole("button", { name: "Apply shared improvement" }));
  expect(await screen.findByText("Improvement applied.")).toBeVisible();
});

// @covers FR-01.83
it("shows newly reported drift after an earlier successful write cached active status", async () => {
  let applied = false;
  mount((request) => {
    if (request.action === "apply") {
      applied = true;
      return Response.json(view("personal", true));
    }
    if (request.action === "preview" && request.scope === "shared" && applied) {
      const current = view("shared");
      return Response.json({
        ...current, active: [{ ...view("personal", true).active[0], drift: ["owners-changed"] }],
      });
    }
    return Response.json({ ...view("personal"), active: applied ? view("personal", true).active : [] });
  });

  open();
  fireEvent.click(await screen.findByRole("button", { name: "Apply to this assistant" }));
  expect(await screen.findByText("The skill text changed.")).toBeVisible();
  await waitFor(() => expect(button("Preview shared option")).toBeEnabled());
  fireEvent.click(button("Preview shared option"));
  expect(await screen.findByText("The shared check still covers only the assistants originally approved.")).toBeVisible();
  expect(screen.queryByText("The skill text changed.")).toBeNull();
});

// @covers FR-01.83
it("automatically previews the exact visible learning and leaves a suggestion with no token read-only", async () => {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: IntersectionObserverCallback) {}
    observe() { this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as never); }
    disconnect() {}
  });
  const calls = mount(() => Response.json({ ...view("personal"), suggestions: [{
    ...view("personal").suggestions[0], kind: "guidance", title: "Keep the opening personal",
    source: "learning", line: 7, token: undefined,
  }] }), true);
  expect(await screen.findByText("Keep the opening personal")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Apply to this assistant" })).toBeNull();
  fireEvent.click(button("Dismiss suggestion"));
  expect(screen.queryByText("Keep the opening personal")).toBeNull();
  expect(calls).toEqual([{ action: "preview", source: "learning", line: 7, hash, scope: "personal" }]);
});

// @covers FR-01.83
it("shows unavailable previews and the active-status error without offering any write", async () => {
  const calls = mount((request) => Response.json({ error: request.action === "preview"
    ? "skill_improvement_unavailable" : "leadwright_transport_failed" }, { status: 503 }));
  open();
  expect(await screen.findByText(/Check the Leadwright installation/)).toBeVisible();
  expect(await screen.findByText("Could not read active improvements.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Apply to this assistant" })).toBeNull();
  fireEvent.click(button("Try preview again"));
  await waitFor(() => expect(calls.filter((r) => r.action === "preview")).toHaveLength(2));
});
