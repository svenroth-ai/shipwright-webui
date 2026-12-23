/*
 * iterate-2026-12-23-transcript-memory-bound: with the head of the session log
 * cut, the Mission tab says so and derives no start time or opening topic from
 * the remaining text.
 */
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../../../hooks/useRunData", () => ({ useRunDetail: () => ({ data: undefined }) }));
vi.mock("../../../hooks/useCampaigns", () => ({ useCampaigns: () => ({ data: undefined }) }));
vi.mock("../../../hooks/useMissionState", () => ({ useMissionState: () => "idle" }));
vi.mock("../../../hooks/useLaunchTask", () => ({ useLaunchTask: () => ({ mutateAsync: vi.fn(), isPending: false }) }));

import { MissionActivityFeed } from "./MissionActivityFeed";
import { useMissionLive } from "../../../hooks/useMissionLive";
import { parseSessionJsonl } from "../../../external/session-parser";
import { deriveActivityFeed, type ActivityFeed } from "../../../lib/missionActivityFeed";
import type { ExternalTask } from "../../../lib/externalApi";

const at = "2026-08-31T09:15:00.000Z";
const line = (o: object) => JSON.stringify({ timestamp: at, ...o }) + "\n";
const userText = (text: string) => line({ type: "user", message: { content: text } });
const edit = line({ type: "assistant", message: { content: [{ type: "tool_use", id: "e1", name: "Edit", input: { file_path: "/a.ts" } }] } });
const orphan = line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "gone", content: "ok" }] } });
const events = (text: string) => parseSessionJsonl(text).events;

// @covers FR-01.66
describe("Mission with a cut session log", () => {
  it("flags the feed and derives no session start time", () => {
    const text = userText("do the thing") + edit;
    const feed = deriveActivityFeed(events(text), null, { truncated: true });
    expect(feed.truncated).toBe(true);
    expect(feed.sessionStartTimestamp).toBeUndefined();
  });

  it("leaves an uncut feed exactly as before", () => {
    const parsed = events(userText("do the thing") + edit);
    const feed = deriveActivityFeed(parsed, null, { truncated: false });
    expect(feed).toEqual(deriveActivityFeed(parsed, null));
    expect(feed.sessionStartTimestamp).toBe(at);
    expect(feed.truncated).toBeUndefined();
  });

  it("derives a window that starts on an orphaned tool result", () => {
    expect(() => deriveActivityFeed(events(orphan + edit), null, { truncated: true })).not.toThrow();
  });

  const TASK = { taskId: "t1", projectId: "p1", title: "" } as unknown as ExternalTask;

  it("shows one muted line that earlier activity is not shown", () => {
    const feed: ActivityFeed = { outcome: "In progress", cards: [], truncated: true };
    render(<MissionActivityFeed feed={feed} commitArtifact={null} task={TASK} />);
    expect(screen.getByTestId("mission-feed-truncated")).toHaveTextContent("Earlier activity is not shown.");
    expect(screen.queryByTestId("mission-feed-session-start")).toBeNull();
  });

  it("shows no such line for an uncut feed", () => {
    render(<MissionActivityFeed feed={{ outcome: "In progress", cards: [] }} commitArtifact={null} task={TASK} />);
    expect(screen.queryByTestId("mission-feed-truncated")).toBeNull();
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );

  it("takes no opening topic from a cut log", () => {
    const text = userText("Fix the login page");
    const { result, rerender } = renderHook(({ truncated }) => useMissionLive(TASK, text, { truncated }), {
      wrapper,
      initialProps: { truncated: false },
    });
    expect(result.current.businessSummary).toBe("Fix the login page");
    rerender({ truncated: true });
    expect(result.current.businessSummary).toBeNull();
  });

  it("keeps the frozen text and its flag together while hidden", () => {
    const { result, rerender } = renderHook(
      (p: { text: string; truncated: boolean; active: boolean }) => useMissionLive(TASK, p.text, p),
      { wrapper, initialProps: { text: userText("first"), truncated: false, active: true } },
    );
    rerender({ text: userText("second"), truncated: true, active: false });
    expect(result.current.feed.truncated).toBeUndefined();
    expect(result.current.businessSummary).toBe("first");
    rerender({ text: userText("second"), truncated: true, active: true });
    expect(result.current.feed.truncated).toBe(true);
  });
});
