/*
 * The chat frame of a Shipwright 2.0 change: step lines, the question and the
 * confirmation as the chat's cards, answered the Inbox's way. Invented changes only.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getTask } from "../../lib/externalApi";
import { fetchSwChatFrame, type SwChatFrame } from "../../lib/swChatApi";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { ChatPane } from "./ChatPane";

vi.mock("../../lib/externalApi", async (orig) => ({ ...(await orig<typeof import("../../lib/externalApi")>()), getTask: vi.fn() }));
vi.mock("../../lib/swChatApi", async (orig) => ({ ...(await orig<typeof import("../../lib/swChatApi")>()), fetchSwChatFrame: vi.fn() }));

const entry = (key: string, extra: Partial<SwQuestionInboxItem>): SwQuestionInboxItem => ({
  kind: "sw_question", taskId: key, sessionUuid: key, taskTitle: "one", projectId: "p", refId: "one", title: "t", text: "body", ...extra,
});
const line = { kind: "notice" as const, id: "l1", level: "info" as const, text: "Plan: Write the plan" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(fetchSwChatFrame).mockReset();
});

function show(frame: SwChatFrame, runtime = "codex") {
  vi.mocked(getTask).mockResolvedValue({ taskId: "sw:p:one", runtime } as never);
  vi.mocked(fetchSwChatFrame).mockResolvedValue(frame);
  const posts: Array<[string, unknown]> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    posts.push([url, JSON.parse(String(init?.body))]);
    return new Response("{}", { status: 200 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ChatPane taskId="sw:p:one" taskState="idle" active onUnsupported={() => undefined} />
    </QueryClientProvider>,
  );
  return posts;
}

describe("the chat frame of a 2.0 change", () => {
  it("shows the step lines, asks in the client's name and sends the answer the Inbox's way, with no message field", async () => {
    const posts = show({ items: [line], entries: [entry("swq:p:stop:one", { action: { type: "answer", decisionId: "d", question: "Which colour?" } })] });
    expect(await screen.findByText("Plan: Write the plan")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("chat-question-card")).toHaveTextContent("Codex asks"));
    expect(screen.queryByRole("textbox", { name: /message/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId("chat-tool-access")).not.toBeInTheDocument();
    expect(screen.queryByTestId("chat-permission-card")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("inbox-sw-answer-input-swq:p:stop:one"), { target: { value: "Blue" } });
    fireEvent.click(screen.getByTestId("inbox-sw-send-swq:p:stop:one"));
    await waitFor(() => expect(posts).toEqual([["/api/external/inbox/sw/p/one", { type: "answer", decisionId: "d", question: "Which colour?", answer: "Blue" }]]));
  });

  it("asks with the Inbox's own field: its limit, its affected line, and the step a run works on", async () => {
    const action = { type: "answer" as const, decisionId: "d", question: "Which colour?" };
    show({ items: [line], working: "Implement: Build it", entries: [entry("swq:p:stop:one", { text: "**Stopped:** Which colour?\n\nAffected: FR-01.01", action })] });
    expect(await screen.findByTestId("inbox-sw-answer-input-swq:p:stop:one")).toHaveAttribute("maxlength", "10000");
    expect(screen.getByTestId("chat-question-card")).toHaveTextContent("Affected: FR-01.01");
    expect(screen.getByTestId("chat-pane")).toHaveTextContent("Implement: Build it");
  });

  it("stays usable when the author's text breaks the renderer, and shows that text plain", async () => {
    const hostile = [`${"- ".repeat(1000)}x`, `${">".repeat(2500)}x`]; // each under the core's 4 KB
    vi.spyOn(console, "error").mockImplementation(() => {});
    show({ items: [
      ...hostile.map((text, i) => ({ kind: "assistant_text" as const, id: `sw-turn-${i + 1}`, text, done: true })),
      { kind: "assistant_text", id: "sw-turn-3", text: "**Still here**", done: true },
    ], entries: [entry("swq:p:stop:one", { action: { type: "answer", decisionId: "d", question: "Which colour?" } })] });
    await waitFor(() => expect(screen.getByTestId("chat-pane")).toHaveTextContent("Still here"), { timeout: 10_000 });
    expect(screen.getByTestId("chat-pane").querySelector("strong")).toHaveTextContent("Still here");
    expect(screen.getByTestId("chat-pane").textContent).toContain(hostile[0]);
    expect(screen.getByTestId("chat-pane").textContent).toContain(hostile[1]); // both shown plain
    expect(screen.getByTestId("chat-pane").querySelector("ul, blockquote")).toBeNull();
    expect(screen.getByTestId("inbox-sw-answer-input-swq:p:stop:one")).toBeInTheDocument();
    vi.mocked(console.error).mockRestore();
  }, 20_000);

  it("shows a diagram of the author as code: nothing is drawn, nothing fetched", async () => {
    const image = vi.fn();
    vi.stubGlobal("Image", image);
    show({ entries: [], items: [
      { kind: "assistant_text", id: "sw-turn-1", text: 'Look:\n\n```mermaid\nflowchart TD\n A@{ img: "https://example.invalid/x" }\n```', done: true },
    ] });
    await waitFor(() => expect(screen.getByTestId("chat-codeblock")).toHaveTextContent("flowchart TD"));
    expect(screen.queryByTestId("smart-viewer-mermaid")).not.toBeInTheDocument();
    expect(image).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("example.invalid"))).toEqual([]);
  });

  it("shows what the author said and ran with the chat's own rows", async () => {
    show({ entries: [], items: [
      { kind: "assistant_text", id: "sw-turn-1", text: "**Done**, see ![a](https://example.invalid/a.png)", done: true },
      { kind: "tool", id: "sw-turn-2", name: "Read", input: {}, status: "done", resultMissing: true, target: "src/chat.css" },
    ] });
    await waitFor(() => expect(screen.getByTestId("chat-pane")).toHaveTextContent("Done, see a"));
    expect(screen.getByTestId("chat-pane")).toHaveTextContent("Read chat.css");
    expect(screen.getByTestId("chat-pane").querySelector("img")).toBeNull();
  });

  it("offers a confirmation with Approve alone and sends exactly what was shown", async () => {
    const action = { type: "confirm" as const, decisionId: "d", digest: "abc", shown: "h", fingerprint: "f" };
    const posts = show({ items: [line], entries: [entry("swq:p:change:one", { text: "**Question:** Right?", action })] }, "claude");
    const card = await screen.findByTestId("chat-plan-card");
    expect(card).toHaveTextContent("To confirm");
    expect(card).toHaveTextContent("Right?");
    expect(screen.queryByTestId("chat-plan-keep")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("chat-plan-approve"));
    await waitFor(() => expect(posts).toEqual([["/api/external/inbox/sw/p/one", action]]));
  });

  it("shows a diagram in the confirmation card as code", async () => {
    const action = { type: "confirm" as const, decisionId: "d", digest: "abc", shown: "h", fingerprint: "f" };
    show({ items: [line], entries: [entry("swq:p:change:one", { text: '```mermaid\nflowchart TD\n A@{ img: "https://example.invalid/x" }\n```', action })] });
    const card = await screen.findByTestId("chat-plan-card");
    await waitFor(() => expect(card.querySelector("code.language-mermaid")).toHaveTextContent("flowchart TD"));
    expect(screen.queryByTestId("smart-viewer-mermaid")).not.toBeInTheDocument();
  });

  it("shows the refusal when the question shown is no longer the current one", async () => {
    show({ items: [line], entries: [entry("swq:p:stop:one", { action: { type: "answer", decisionId: "d", question: "Which colour?" } })] });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "The question changed. Read it again." }), { status: 409 })));
    fireEvent.change(await screen.findByTestId("inbox-sw-answer-input-swq:p:stop:one"), { target: { value: "Blue" } });
    fireEvent.click(screen.getByTestId("inbox-sw-send-swq:p:stop:one"));
    expect(await screen.findByText(/The question changed/)).toBeInTheDocument();
  });

  it("waits while the change is not read yet", async () => {
    show({ items: [], entries: [] });
    await waitFor(() => expect(fetchSwChatFrame).toHaveBeenCalled());
    expect(screen.getByText("Loading chat…")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-empty")).not.toBeInTheDocument();
  });

  it("keeps the card and what is typed while the change is read again", async () => {
    const asked = entry("swq:p:stop:one", { action: { type: "answer", decisionId: "d", question: "Which colour?" } });
    show({ items: [line], entries: [asked] });
    fireEvent.change(await screen.findByTestId("inbox-sw-answer-input-swq:p:stop:one"), { target: { value: "Blue" } });
    vi.mocked(fetchSwChatFrame).mockResolvedValue({ items: [], entries: [] }); // the next poll finds it not read yet
    await waitFor(() => expect(fetchSwChatFrame).toHaveBeenCalledTimes(2), { timeout: 6_000 });
    expect(screen.getByTestId("inbox-sw-answer-input-swq:p:stop:one")).toHaveValue("Blue");
  }, 10_000);

  it("says why it stopped where nothing is answered here", async () => {
    show({ items: [line], entries: [entry("swq:p:stop:one", { text: "**Stopped:** Test failed\n\nNo decision is needed.", action: { type: "resume", question: "Test failed" } })] });
    expect(await screen.findByTestId("sw-chat-stop")).toHaveTextContent(/^Stopped: Test failed$/);
    expect(screen.queryByTestId("chat-question-card")).not.toBeInTheDocument();
    expect(screen.queryByTestId("chat-plan-card")).not.toBeInTheDocument();
  });

  it("shows the chat with its message field once the change names a session, with the cards inside it", async () => {
    vi.stubGlobal("WebSocket", class { readyState = 0; send() {} close() {} addEventListener() {} });
    show({ live: true, items: [line, { kind: "notice", id: "w", level: "warn", text: "The last read failed: x" }], working: "Implement: Build it",
      entries: [entry("swq:p:stop:one", { action: { type: "answer", decisionId: "d", question: "Which colour?" } })] }, "claude");
    expect(await screen.findByRole("textbox", { name: /message/i })).toBeEnabled();
    expect(screen.getByTestId("chat-question-card")).toHaveTextContent("Claude asks");
    expect(screen.getByTestId("sw-chat-working")).toHaveTextContent("Implement: Build it");
    expect(screen.getByTestId("chat-pane")).toHaveTextContent("The last read failed: x");
    // The step lines stay: reviews and checks are among them.
    expect(screen.getByTestId("chat-pane")).toHaveTextContent("Plan: Write the plan");
    expect(screen.getByTestId("chat-chip-model")).toBeInTheDocument();
    expect(screen.getByTestId("chat-chip-mode-fixed")).toHaveTextContent("Unattended step");
    expect(screen.queryByText("Ask before edits")).not.toBeInTheDocument();
  });

  it("shows the new text with a Yes after sw moved on from the confirmed one", async () => {
    const confirm = (proposal: string) => entry("swq:p:confirm:one", { text: proposal,
      action: { type: "confirm", decisionId: "d", digest: proposal, shown: proposal } });
    show({ items: [line], entries: [confirm("Old proposal")] }, "claude");
    const yes = await screen.findByRole("button", { name: /approve|yes|confirm/i });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "The proposal has changed. Read it again and confirm." }), { status: 409 })));
    vi.mocked(fetchSwChatFrame).mockResolvedValue({ items: [line], entries: [confirm("New proposal")] });
    fireEvent.click(yes);
    await waitFor(() => expect(screen.getByTestId("chat-pane")).toHaveTextContent("New proposal"), { timeout: 10_000 });
    expect(screen.getByTestId("chat-pane")).toHaveTextContent("The proposal has changed.");
    await waitFor(() => expect(screen.getByRole("button", { name: /approve|yes|confirm/i })).toBeEnabled(), { timeout: 8_000 });
  }, 15_000);

  it("says in the live chat that the author output could not be read, and that older messages may be gone", async () => {
    vi.stubGlobal("WebSocket", class { readyState = 0; send() {} close() {} addEventListener() {} });
    show({ live: true, items: [line, { kind: "notice", id: "sw-turns-failed", level: "warn", text: "Author output could not be read: x" }], entries: [] }, "claude");
    expect(await screen.findByText("Author output could not be read: x")).toBeInTheDocument();
    expect(screen.queryByText("Earlier messages of yours may no longer be shown.")).not.toBeInTheDocument();
  });

  it("says once that older messages may be gone when the turn output starts later", async () => {
    vi.stubGlobal("WebSocket", class { readyState = 0; send() {} close() {} addEventListener() {} });
    show({ live: true, items: [line, { kind: "notice", id: "sw-turn-earlier", level: "info", text: "Earlier activity is not shown." }], entries: [] }, "claude");
    expect(await screen.findByText("Earlier messages of yours may no longer be shown.")).toBeInTheDocument();
    expect(screen.queryByText("Earlier activity is not shown.")).not.toBeInTheDocument();
  });
});

describe("the chat frame after an answer", () => {
  afterEach(() => vi.useRealTimers());

  // @covers FR-01.86
  it("is read again at once and then every second", async () => {
    vi.useFakeTimers();
    show({ items: [line], entries: [entry("swq:p:stop:one", { action: { type: "answer", decisionId: "d", question: "Which colour?" } })] });
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.change(screen.getByTestId("inbox-sw-answer-input-swq:p:stop:one"), { target: { value: "Blue" } });
    fireEvent.click(screen.getByTestId("inbox-sw-send-swq:p:stop:one"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    const read = vi.mocked(fetchSwChatFrame).mock.calls.length;
    expect(read).toBeGreaterThan(1);
    await act(() => vi.advanceTimersByTimeAsync(2_500));
    expect(vi.mocked(fetchSwChatFrame).mock.calls.length).toBeGreaterThanOrEqual(read + 2);
  });
});
