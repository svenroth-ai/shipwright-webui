/*
 * A hidden Mission (FR-01.38): no run or campaign polling and no re-deriving of
 * the feed; showing it again catches up.
 *
 * @covers FR-01.38
 */
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const calls = vi.hoisted(() => ({ run: [] as boolean[], campaigns: [] as boolean[], parsed: [] as string[] }));
vi.mock("./useRunData", () => ({
  useRunDetail: (_p: unknown, _r: unknown, active = true) => {
    calls.run.push(active);
    return { data: undefined };
  },
}));
vi.mock("./useCampaigns", () => ({
  useCampaigns: (_p: unknown, opts: { enabled: boolean }) => {
    calls.campaigns.push(opts.enabled);
    return { data: undefined };
  },
}));
vi.mock("./useMissionState", () => ({ useMissionState: () => "idle" }));
vi.mock("../external/session-parser", () => ({
  parseSessionJsonl: (content: string) => {
    calls.parsed.push(content);
    return { events: [] };
  },
}));

import type { ExternalTask } from "../lib/externalApi";
import { useMissionLive } from "./useMissionLive";

const task = { taskId: "t", projectId: "p", title: "campaign: demo", runId: "r" } as ExternalTask;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

// @covers FR-01.38
describe("useMissionLive while Mission is hidden", () => {
  it("stops run and campaign polling and does not re-read the transcript until shown", () => {
    const hook = renderHook(({ content, active }) => useMissionLive(task, content, { active }), {
      initialProps: { content: "one", active: true },
      wrapper,
    });
    hook.rerender({ content: "two", active: false });
    hook.rerender({ content: "three", active: false });
    expect(calls.parsed).toEqual(["one"]);
    expect(calls.run.at(-1)).toBe(false);
    expect(calls.campaigns.at(-1)).toBe(false);
    hook.rerender({ content: "three", active: true });
    expect(calls.parsed).toEqual(["one", "three"]);
    expect(calls.run.at(-1)).toBe(true);
    expect(calls.campaigns.at(-1)).toBe(true);
  });
});
