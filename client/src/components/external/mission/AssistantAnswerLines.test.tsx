/*
 * AssistantAnswerLines.test.tsx — the Mission activity line per watcher answer
 * (assistant-sessions WU 11). msw serves GET .../answers.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "../../../test/mocks/server";
import { AssistantAnswerLines } from "./AssistantAnswerLines";

const LINES = [
  { at: "2026-12-02T10:00:00Z", assistant: "weekly-watcher", kind: "menu", option: 2, label: "Green", preview: null, writtenHash: "h1", landed: true },
  { at: "2026-12-02T10:30:00Z", assistant: "weekly-watcher", kind: "text", option: null, label: null, preview: "Yes, publish it.", writtenHash: "h2", landed: null },
  { at: "2026-12-02T10:45:00Z", assistant: "weekly-watcher", kind: "menu", option: 1, label: "Red", preview: null, writtenHash: "h3", landed: false },
];

describe("AssistantAnswerLines", () => {
  // @covers FR-01.10
  it("shows one line per sent answer, with the purple assistant pill and what was answered", async () => {
    server.use(http.get("/api/external/tasks/:id/answers", () => HttpResponse.json({ answers: LINES })));
    render(<AssistantAnswerLines taskId="t-1" />);
    await waitFor(() => expect(screen.getAllByTestId("mission-feed-answer")).toHaveLength(3));
    const [menu, text, unconfirmed] = screen.getAllByTestId("mission-feed-answer");
    expect(menu).toHaveTextContent("chose 2. Green");
    expect(text).toHaveTextContent("Yes, publish it.");
    expect(screen.getAllByRole("img", { name: "Answered by assistant weekly-watcher" })).toHaveLength(3);
    expect(unconfirmed).toHaveTextContent("not seen in the transcript");
    expect(screen.getAllByTestId("mission-feed-answer-unconfirmed")).toHaveLength(1);
  });

  // @covers FR-01.10
  it("switching to a task without answers never keeps the previous task's lines", async () => {
    server.use(http.get("/api/external/tasks/:id/answers", ({ params }) => HttpResponse.json({ answers: params.id === "t-1" ? LINES : [] })));
    const { rerender } = render(<AssistantAnswerLines taskId="t-1" />);
    await waitFor(() => expect(screen.getAllByTestId("mission-feed-answer")).toHaveLength(3));
    rerender(<AssistantAnswerLines taskId="t-2" />);
    await waitFor(() => expect(screen.queryAllByTestId("mission-feed-answer")).toHaveLength(0));
  });

  // @covers FR-01.10
  it("renders nothing without answers (a WebUI without Leadwright) or when the read fails", async () => {
    const { container } = render(<AssistantAnswerLines taskId="t-1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
    server.use(http.get("/api/external/tasks/:id/answers", () => HttpResponse.json({ error: "x" }, { status: 503 })));
    const failed = render(<AssistantAnswerLines taskId="t-2" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(failed.container).toBeEmptyDOMElement();
  });

  // @covers FR-01.38
  it("asks nothing while the feed is hidden, and reads again once shown", async () => {
    let reads = 0;
    server.use(http.get("/api/external/tasks/:id/answers", () => {
      reads += 1;
      return HttpResponse.json({ answers: LINES });
    }));
    const { rerender } = render(<AssistantAnswerLines taskId="t-1" active={false} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(reads).toBe(0);
    rerender(<AssistantAnswerLines taskId="t-1" />);
    await waitFor(() => expect(screen.getAllByTestId("mission-feed-answer")).toHaveLength(3));
  });
});
