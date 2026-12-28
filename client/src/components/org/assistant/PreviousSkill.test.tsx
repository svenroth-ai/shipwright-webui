import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { learningKeys } from "../../../lib/learningsApi";
import { PreviousSkill } from "./PreviousSkill";

afterEach(() => vi.unstubAllGlobals());

// @covers FR-01.84
it("looks up the previous skill without switching and restores only on explicit approval", async () => {
  const cache = new QueryClient();
  const invalidate = vi.spyOn(cache, "invalidateQueries");
  const calls: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({ previous: "brief" });
  }));
  render(<QueryClientProvider client={cache}><PreviousSkill view={{ id: "planner", skill: "new-brief", rev: 7 } as AssistantPageView} /></QueryClientProvider>);
  fireEvent.click(screen.getByText("Previous skill version"));
  fireEvent.click(screen.getByText("Check previous version"));
  const approve = await screen.findByText("Restore brief");
  const lookup = { action:"previous", assistantId:"planner", skill:"new-brief", assistantRevision:7 };
  expect(calls).toEqual([lookup]);
  expect(invalidate).not.toHaveBeenCalled();
  fireEvent.click(approve);
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(6));
  expect(invalidate).toHaveBeenCalledWith({queryKey:learningKeys.all("planner")});
  expect(invalidate).toHaveBeenCalledWith({queryKey:learningKeys.reminders});
  expect(calls).toEqual([lookup, { ...lookup, restore:true }]);
});
