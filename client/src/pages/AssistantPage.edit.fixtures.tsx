/*
 * AssistantPage.edit.fixtures.tsx - the shared setup of AssistantPage.edit.test and its split-off parts (pure move, nothing edited).
 */
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, vi } from "vitest";
import AssistantPage from "./AssistantPage";
import { fetchLeadLearnings, fetchLeadsRoster, fetchOrgChart } from "../lib/orgApi";
import { fetchAssistantControl, fetchAssistantSkillOverview, fetchAssistantPage, fetchAssistantSkillText, type AssistantPageView } from "../lib/assistantApi";
import { fetchLearningList } from "../lib/learningsApi";
import { resetCheckTaskMemory } from "../components/org/assistant/AssistantControlFix";

export const page = vi.mocked(fetchAssistantPage);
export const control = vi.mocked(fetchAssistantControl);
export const overview = vi.mocked(fetchAssistantSkillOverview);

export function view(over: Partial<AssistantPageView> = {}): AssistantPageView {
  return {
    id: "planner",
    rev: 4,
    name: "Content planner",
    skill: "content-planner",
    reportsTo: { id: "boss", name: "Head of content" },
    manages: [],
    stage: "proposes",
    status: "active",
    wake: { schedule: "0 8 * * 1-5", event: null, from: null },
    output: "content plan",
    approver: null,
    trustsApprover: false,
    approvedInARow: null,
    readRoots: [],
    writeRoots: ["C:/content/drafts"],
    budgetUsd: 20,
    finished: [],
    finishedTotal: 0,
    finishedError: null,
    ...over,
  };
}

export const CHART = {
  version: 1,
  po: "you",
  leads: {
    planner: { domain: "planner", name: "Content planner", reports_to: "boss", manages: [], skill: "content-planner", stage: "proposes", status: "active", output: "content plan" },
    writer: { domain: "writer", name: "Content writer", reports_to: "planner", manages: [], skill: "content-writer", stage: "acts", status: "active", output: "post" },
  },
};

export type Reply = { status: number; body: unknown };
export type Calls = Array<{ url: string; method: string; body: unknown; headers: Record<string, string> }>;

export function stubFetch(routes: Record<string, Reply | (() => Reply | Promise<Reply>)>): Calls {
  const calls: Calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: (init?.headers ?? {}) as Record<string, string> });
      if (method === "POST" && url === "/api/org/leads/planner/work" && !routes[`POST ${url}`]) {
        return {ok:false,status:503,json:async()=>({error:"work_reviews_unavailable"})};
      }
      if (method === "POST" && url === "/api/org/leads/planner/skill-references" && !routes[`POST ${url}`]) {
        return {ok:false,status:503,json:async()=>({error:"shared_skills_unavailable"})};
      }
      const key = Object.keys(routes)
        .filter((k) => `${method} ${url}`.startsWith(k))
        .sort((a, b) => b.length - a.length)[0];
      if (!key) return { ok: false, status: 404, json: async () => ({ error: "not_stubbed" }) };
      const r = routes[key];
      const { status, body } = typeof r === "function" ? await r() : r;
      return { ok: status < 300, status, json: async () => body };
    }),
  );
  return calls;
}

/** Only the writes: the page's other sections read through fetch too. */
export function posts(calls: Calls): Calls {
  return calls.filter((c) => c.method === "POST" &&
    !(c.url === "/api/org/skill-creator" && ["read", "listDrafts"].includes((c.body as { action?: string } | undefined)?.action ?? "")) &&
    !(c.url === "/api/org/assistant-chats" && ["list","board"].includes((c.body as { action?: string } | undefined)?.action ?? "")) &&
    c.url !== "/api/org/leads/planner/work" && c.url !== "/api/org/leads/planner/skill-references");
}

export function setup(pageView = view(), underControl = false) {
  vi.mocked(fetchOrgChart).mockResolvedValue(CHART as never);
  vi.mocked(fetchLeadsRoster).mockResolvedValue({ leads: [] });
  vi.mocked(fetchLeadLearnings).mockResolvedValue("");
  vi.mocked(fetchLearningList).mockResolvedValue({ lines: [], unfolded: 0, listHash: "0123456789abcdef", remind: false });
  vi.mocked(fetchAssistantSkillText).mockResolvedValue("# Content planner");
  page.mockResolvedValue(pageView);
  control.mockResolvedValue({ underControl, changedSinceControl: false });
  overview.mockResolvedValue({ skill: pageView.skill, baseline: underControl ? "present" : "absent", capabilitiesExcerpt: false,
    intent: { purpose: "Plan the week.", capabilities: [{ id: "CAP-1", text: "Organise topics." }],
      scenarios: [], nonGoals: [{ id: "NG-1", text: "Publishing is outside scope." }], source: "derived" } });
}

export function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/org/assistants/planner"]}>
        <Routes>
          <Route path="/org/assistants/:assistantId" element={<AssistantPage />} />
          <Route path="/org" element={<div data-testid="org-page" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  resetCheckTaskMemory();
});
