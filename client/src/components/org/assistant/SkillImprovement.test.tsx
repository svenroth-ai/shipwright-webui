import { StrictMode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { improvementKey, type ImprovementRequest, type ImprovementView, type LearningAssessmentRequest } from "../../../lib/skillImprovementApi";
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
    {learning ? <LearningImprovement id="planner" line={7} hash={hash} expectedSkill="studio" />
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

function showVisibleLearning() {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: IntersectionObserverCallback) {}
    observe() { this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as never); }
    disconnect() {}
  });
}

// @covers FR-01.83
it("automatically assesses the exact visible learning and leaves a suggestion with no token read-only", async () => {
  showVisibleLearning();
  const calls = mount(() => Response.json({ ...view("personal"), suggestions: [{
    ...view("personal").suggestions[0], kind: "guidance", title: "Keep the opening personal",
    source: "learning", line: 7, token: undefined,
  }] }), true);
  expect(await screen.findByText("Keep the opening personal")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Apply to this assistant" })).toBeNull();
  fireEvent.click(button("Dismiss suggestion"));
  expect(screen.queryByText("Keep the opening personal")).toBeNull();
  expect(calls).toEqual([{ action: "assess", source: "learning", line: 7, hash, scope: "personal" }]);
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

// @covers FR-01.83
it("reviews a generated personal program before applying and does not restart the assessment", async () => {
  showVisibleLearning();
  const calls = mount((request) => Response.json(request.action === "apply" ? { ...view("personal", true), suggestions: [] } : {
    ...view("personal"), assessment: { state: "ready", message: "The proposed check has two test cases.", cached: true },
    suggestions: [{ ...view("personal").suggestions[0], title: "Require a Next steps section", source: "learning", line: 7,
      verification: "Both example tests passed.",
      program: { code: "report.includes('<script>')", tests: [{ input: "Next steps", expected: true }, { input: "", expected: false }] } }],
  }), true);
  expect(await screen.findByText("Claude’s assessment · saved result.")).toBeVisible();
  expect(await screen.findByText("Both example tests passed.")).toBeVisible();
  expect(screen.getByText("report.includes('<script>')")).not.toBeVisible();
  fireEvent.click(screen.getByText("Inspect code and tests"));
  expect(screen.getByText("report.includes('<script>')")).toBeVisible();
  expect(screen.getByText("Expected: Refuse")).toBeVisible();

  fireEvent.click(button("Review output check"));
  const dialog = await screen.findByTestId("skill-improvement-confirm");
  expect(dialog).toHaveTextContent("Studio planner");
  expect(calls.map(({ action }) => action)).toEqual(["assess"]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  fireEvent.click(button("Review output check"));
  fireEvent.click(within(await screen.findByTestId("skill-improvement-confirm")).getByRole("button", { name: "Apply output check" }));
  expect(await screen.findByText("Improvement applied.")).toBeVisible();
  expect(calls.map(({ action }) => action)).toEqual(["assess", "apply"]);
});

// @covers FR-01.83
it("leaves a pending assessment alone until explicitly refreshed and labels the basic budget fallback", async () => {
  showVisibleLearning();
  let refreshed = false;
  const calls = mount(() => {
    const state = refreshed ? "budget" : "pending";
    refreshed = true;
    return Response.json({ ...view("personal"), assessment: { state, message: "Budget and status checked.", cached: false },
      suggestions: [{ ...view("personal").suggestions[0], kind: "configuration", source: "learning", line: 7,
        question: "Which workspace should receive reports?", token: undefined }] });
  }, true);
  expect(await screen.findByText("Claude’s assessment is still pending.")).toBeVisible();
  expect(screen.queryByText("Which workspace should receive reports?")).toBeNull();
  expect(calls.map(({ action }) => action)).toEqual(["assess"]);
  fireEvent.click(button("Check assessment again"));
  expect(await screen.findByText("Showing basic suggestions.")).toBeVisible();
  expect(screen.getByText(/Which workspace should receive reports/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Apply|Review output check/ })).toBeNull();
  expect(calls.map(({ action }) => action)).toEqual(["assess", "assess"]);
});

function assessmentView(line: number): ImprovementView {
  const current = view("personal");
  return { ...current, suggestions: [{ ...current.suggestions[0], source: "learning", line, title: "Suggestion for line " + line }] };
}

function holdFirstAssessment() {
  const requests: LearningAssessmentRequest[] = [];
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/org-chart")) return Response.json(chart);
    expect(init.signal).toBeUndefined();
    const request = JSON.parse(String(init.body)) as LearningAssessmentRequest;
    requests.push(request);
    if (request.line === 7) await hold;
    return Response.json(assessmentView(request.line));
  }));
  return { requests, release };
}

function learningPanel(line: number) {
  return <LearningImprovement key={line} id="planner" line={line} hash={hash} expectedSkill="studio" />;
}

// @covers FR-01.83
it("drops an unmounted queued assessment under StrictMode and caches the dispatched result", async () => {
  showVisibleLearning();
  const { requests, release } = holdFirstAssessment();
  const client = new QueryClient();
  const parallel = (lines: number[]) => <StrictMode><QueryClientProvider client={client}>
    {lines.map(learningPanel)}
  </QueryClientProvider></StrictMode>;
  const page = render(parallel([7, 8, 9]));
  try {
    await waitFor(() => expect(requests.map(({ line }) => line)).toEqual([7]));
    page.rerender(parallel([9]));
    release();
    expect(await screen.findByText("Suggestion for line 9")).toBeVisible();
    expect(requests.map(({ line }) => line)).toEqual([7, 9]);

    page.rerender(parallel([7, 8, 9]));
    expect(await screen.findByText("Suggestion for line 7")).toBeVisible();
    expect(await screen.findByText("Suggestion for line 8")).toBeVisible();
    expect(requests.map(({ line }) => line)).toEqual([7, 9, 8]);
  } finally {
    release();
  }
});

// @covers FR-01.83
it("drops a queued shared assessment when the operator returns to personal scope before dispatch", async () => {
  showVisibleLearning();
  const { requests, release } = holdFirstAssessment();
  const client = new QueryClient();
  const target = { source: "learning", line: 8, hash };
  client.setQueryData([...improvementKey("planner"), "assess", target, "personal", "studio"], assessmentView(8));
  render(<StrictMode><QueryClientProvider client={client}>{learningPanel(7)}{learningPanel(8)}</QueryClientProvider></StrictMode>);
  try {
    await waitFor(() => expect(requests.map(({ line }) => line)).toEqual([7]));
    fireEvent.click(await screen.findByRole("button", { name: "Preview shared option" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to personal preview" }));
    release();
    expect(await screen.findByText("Suggestion for line 7")).toBeVisible();
    expect(screen.getByText("Suggestion for line 8")).toBeVisible();
    expect(requests.map(({ line, scope }) => ({ line, scope }))).toEqual([{ line: 7, scope: "personal" }]);
  } finally {
    release();
  }
});
