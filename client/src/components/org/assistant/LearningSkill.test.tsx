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
  const message = await screen.findByLabelText("Your goal");
  expect(requests).toEqual([{ action: "read" }]);
  expect(screen.queryByRole("checkbox", { name: "Unconfirmed rule" })).toBeNull();
  fireEvent.change(message, { target: { value: "Write a decision brief." } });
  fireEvent.click(screen.getByRole("button", { name: "Send to Claude" }));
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
