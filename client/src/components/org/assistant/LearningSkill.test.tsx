import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { DraftRequest } from "../../../lib/skillCreatorApi";
import { LearningSkillButton } from "./LearningSkill";

const ref = { line: 1, hash: "a".repeat(16) };
const lesson = "Put the project decision first.";
const lines = [
  { ...ref, text: "- 2026-12-15 [importance=3 source=operator scope=lead]: " + lesson + " → decision_log.md ADR-0001 (learning.decision-first)", valid: true, folded: true },
  { line: 2, hash: "b".repeat(16), text: "- 2026-12-15: Unconfirmed rule → beat 2", valid: true, folded: false },
];
const empty = { revision: 0, messages: [], ready: false, costUsd: null };
const plan = { name: "decision-brief", intent: "Write a project decision brief.", capabilities: ["Put the decision first"],
  scenarios: ["Start with the approved project decision."], boundaries: ["Keep a draft."], instructions: "Use the approved decision." };
const ready = { revision: 1, messages: [{ role: "assistant", text: "Here is the checked plan." }],
  source: { assistantId: "planner", learnings: [ref] }, ready: true, costUsd: 0.05, plan, audit: "Keep the successful prompt in the brief." };
const saved = { ...ready, ready: false, revision: 2, folder: "/local/decision-brief" };

afterEach(() => vi.unstubAllGlobals());

function mount() {
  const activated = vi.fn();
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = render(<QueryClientProvider client={cache}><LearningSkillButton id="planner" lines={lines}
    disabled={false} onActivated={activated} /></QueryClientProvider>);
  return { ...rendered, activated, cache };
}

async function openCreator() {
  fireEvent.click(screen.getByRole("button", { name: "Create a skill from learnings" }));
  expect(await screen.findByRole("checkbox", { name: lesson })).toBeChecked();
  await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

// @covers FR-01.84
it("passes selected learning references to the creator and requires a separate activation confirmation", async () => {
  const requests: DraftRequest[] = [];
  const replies = { read: empty, turn: ready, save: saved, activate: saved, restore: saved };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.endsWith("/skill-creator")) return Response.json({ rev: 7, name: "Studio planner", status: "active" });
    const request = JSON.parse(String(init?.body)) as DraftRequest;
    if ((request.action as string) === "inspect") return Response.json({ problems: [] });
    requests.push(request);
    return Response.json(request.action === "discard" ? empty : replies[request.action]);
  }));
  const { activated, cache, unmount } = mount();
  await openCreator();
  const message = await screen.findByLabelText("Message Claude");
  expect(screen.getByText(/I’ll use your 1 selected learning\./)).toBeVisible();
  expect(requests).toEqual([{ action: "read" }]);
  expect(screen.queryByRole("checkbox", { name: "Unconfirmed rule" })).toBeNull();
  fireEvent.change(message, { target: { value: "Write a decision brief." } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  fireEvent.click(await screen.findByRole("button", { name: "Save skill" }));
  fireEvent.click(await screen.findByRole("button", { name: "Check and use this skill" }));
  expect(screen.getByRole("dialog", { name: "Use this skill for Studio planner?" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(requests).toEqual([{ action: "read" }, { action: "turn", revision: 0, message: "Write a decision brief.", source: ready.source },
    { action: "save", revision: 1 }]);
  expect(activated).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Check and use this skill" }));
  fireEvent.click(screen.getByRole("button", { name: "Use skill" }));
  await waitFor(() => expect(activated).toHaveBeenCalledOnce());
  expect(requests.at(-1)).toEqual({ action: "activate", revision: 2, assistantRevision: 7 });
  unmount();
  cache.clear();
});

// @covers FR-01.84
it("withholds another assistant's draft and does not use it from a learning selection", async () => {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => JSON.parse(String(init?.body ?? "{}")).action === "inspect" ? Response.json({ problems: [] }) : url.endsWith("/skill-creator")
    ? Response.json({ ...saved, source: { ...saved.source, assistantId: "another" } })
    : Response.json({ rev: 7, name: "Studio planner", status: "active" }));
  vi.stubGlobal("fetch", fetch);
  const { activated, cache, unmount } = mount();
  await openCreator();
  expect(await screen.findByText(/Another skill conversation is saved/)).toBeVisible();
  expect(screen.queryByText("Write a project decision brief.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Check and use this skill" })).toBeNull();
  expect(activated).not.toHaveBeenCalled();
  unmount();
  cache.clear();
});

// @covers FR-01.84
it("keeps unresolved sources visible and requests public research in chat when improving", async () => {
  const calls: DraftRequest[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.endsWith("/skill-creator")) return Response.json({ rev: 7, skill: "briefs", name: "Studio planner", status: "active" });
    const q = JSON.parse(String(init?.body));
    if (q.action === "inspect") return Response.json({ problems: [{ line: 1, reason: "Source unavailable." }] });
    calls.push(q);
    if (q.action === "read") return Response.json(empty);
    return Response.json({ ...ready, source: q.source, base: "briefs", before: "Original guidance", preview: "Updated guidance",
      research: { sources: [{ title: "Public examples", url: "https://example.org/guide", finding: "Start with a decision." }] } });
  }));
  const { cache, unmount } = mount();
  await openCreator();
  expect(await screen.findByText(/Source unavailable/)).toBeVisible();
  expect(calls).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Exclude unresolved learnings" }));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "existing" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.change(await screen.findByLabelText("Message Claude"), { target: { value: "Research report design" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByRole("link", { name: /Public examples/ })).toHaveAttribute("href", "https://example.org/guide");
  expect(calls[1]).toEqual({ action: "turn", revision: 0, message: "Research report design",
    base: "briefs", source: { assistantId: "planner", learnings: [] } });
  expect(screen.getByText("Original guidance")).toBeInTheDocument();
  expect(screen.getByText("Updated guidance")).toBeInTheDocument();
  unmount();
  cache.clear();
});

// @covers FR-01.84
it("opens the improvement conversation for an existing assistant without learnings", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/skill-creator")
    ? Response.json(empty) : Response.json({ rev: 8, skill: "briefs", name: "Studio planner", status: "active" })));
  const cache = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={cache}><LearningSkillButton skill="briefs" id="planner" lines={[]}
    disabled={false} onActivated={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Improve current skill" }));
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  expect(await screen.findByLabelText("Message Claude")).toBeVisible();
  expect(screen.getByText(/What would you like to change/)).toBeVisible();
  expect(screen.getByLabelText("References")).toBeVisible();
  unmount();
  cache.clear();
});

// @covers FR-01.84
it("never offers to improve the bundled observer without sources", () => {
  const { unmount } = render(<LearningSkillButton bundledObserver skill="leadwright-observer" id="planner" lines={[]}
    disabled={false} onActivated={vi.fn()} />);
  expect(screen.queryByRole("button")).toBeNull();
  unmount();
});

// @covers FR-01.84
it("offers only new skill creation for the actual bundled watcher and uses the log's concise labels", async () => {
  const full = "D78C44D47000000000000000000000000";
  const decision = `## ${full} [2026-12-15T09:00:00Z] planner\n\n- Rule\n`;
  const confirmed = { ...lines[0]!, text: lines[0]!.text.replace("ADR-0001", full) };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/file?path=decision_log.md")
    ? new Response(decision) : Response.json({ rev: 7, skill: "leadwright-observer", bundledObserver: true, name: "Watcher", status: "active" })));
  const cache = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={cache}><LearningSkillButton bundledObserver skill="leadwright-observer" id="planner" lines={[confirmed]}
    disabled={false} onActivated={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Create a skill from learnings" }));
  expect(await screen.findByText("D78C44D47")).toBeVisible();
  expect(screen.queryByText(full)).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Improve current skill" })).toBeNull();
  unmount();
  cache.clear();
});

// @covers FR-01.84
it("retains the unsent goal and local reference across a research-first turn", async () => {
  const calls: DraftRequest[] = [];
  const second = { ...lines[0]!, line: 3, hash: "c".repeat(16), text: lines[0]!.text.replace(lesson, "Keep exceptions.") };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.endsWith("/skill-creator")) return Response.json({ rev: 7, skill: "briefs", name: "Studio planner", status: "active" });
    const q = JSON.parse(String(init?.body));
    if (q.action === "inspect") return Response.json({ problems: [] });
    calls.push(q);
    if (q.action === "read") return Response.json(empty);
    return Response.json({ ...empty, revision: 1, source: q.source, messages: [{role:"assistant",text:"Review findings."}] });
  }));
  const cache = new QueryClient();
  const { unmount } = render(<QueryClientProvider client={cache}><LearningSkillButton skill="briefs" id="planner" lines={[...lines, second]}
    disabled={false} onActivated={vi.fn()} /></QueryClientProvider>);
  await openCreator();
  expect(await screen.findByText(/I’ll use your 2 selected learnings\./)).toBeVisible();
  fireEvent.click(await screen.findByLabelText("References"));
  const message = "Recherchiere aktuelle UX-Best-Practices und ergänze die Referenzdatei";
  fireEvent.change(screen.getByLabelText("Message Claude"), { target: { value: message } });
  fireEvent.change(screen.getByLabelText(/Include a skill reference/), { target: { value: "briefs/references/style.md" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(calls[1]).toMatchObject({ message, reference:"briefs/references/style.md" }));
  expect(calls[1]).not.toHaveProperty("researchTopic");
  unmount();
  cache.clear();
});
