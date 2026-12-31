/*
 * The chat frame of a Shipwright 2.0 change: step lines, the question and the
 * confirmation as the chat's cards, answered the Inbox's way. Invented changes only.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getTask } from "../../lib/externalApi";
import { fetchSwChatFrame, type SwChatFrame } from "../../lib/swChatApi";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { ChatPane } from "./ChatPane";
import { SW_NO_COMMANDS, SW_NO_MODE, SW_NO_MODEL, SW_NO_PICTURES } from "./SwComposer";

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
  it("shows the step lines, asks in the client's name and sends the answer the Inbox's way", async () => {
    const posts = show({ items: [line], entries: [entry("swq:p:stop:one", { action: { type: "answer", decisionId: "d", question: "Which colour?" } })] });
    expect(await screen.findByText("Plan: Write the plan")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("chat-question-card")).toHaveTextContent("Codex asks"));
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
});

describe("the message field of a 2.0 change", () => {
  const said = "Message recorded for the next author turn";
  const answering = (status: number, body: object) => {
    const spy = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", spy);
    return () => spy.mock.calls.filter(([url]) => url.endsWith("/message"));
  };
  const type = async (text: string) => {
    const field = await screen.findByTestId("chat-input");
    fireEvent.change(field, { target: { value: text } });
    return field;
  };

  // @covers FR-01.01
  it("is the chat's own composer, whole: pictures, model and mode menu are there", async () => {
    show({ items: [line], entries: [] });
    const field = await screen.findByTestId("chat-input");
    expect(screen.getByTestId("chat-composer")).toContainElement(field);
    for (const id of ["chat-attach", "chat-file-input", "chat-chip-model", "chat-chip-mode"]) expect(screen.getByTestId(id)).toBeEnabled();
    expect(screen.queryByTestId("chat-stop")).not.toBeInTheDocument();
  });

  // @covers FR-01.01
  it("keeps a picture and the text, sends nothing and says why; the text goes once the picture is removed", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:picture", revokeObjectURL: () => undefined }));
    show({ items: [line], entries: [] });
    await screen.findByTestId("chat-input");
    const posts = answering(200, { message: said });
    const field = await type("See this");
    fireEvent.change(screen.getByTestId("chat-file-input"), { target: { files: [new File(["x"], "shot.png", { type: "image/png" })] } });
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(await screen.findByTestId("sw-chat-said")).toHaveTextContent(SW_NO_PICTURES);
    expect(field).toHaveValue("See this");
    expect(screen.getByRole("img", { name: "shot.png" })).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("paste-image"))).toHaveLength(0);
    fireEvent.click(screen.getByTestId("chat-thumb-remove"));
    fireEvent.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  // @covers FR-01.01
  it("keeps a slash command and says why, and takes a path as text", async () => {
    show({ items: [line], entries: [] });
    await screen.findByTestId("chat-input");
    const posts = answering(200, { message: said });
    const field = await type("/compact now");
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(await screen.findByTestId("sw-chat-said")).toHaveTextContent(SW_NO_COMMANDS);
    expect(field).toHaveValue("/compact now");
    expect(posts()).toHaveLength(0);
    await type("/src/a.ts is broken");
    fireEvent.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  // @covers FR-01.01
  it("says when a model or a mode is picked that it cannot change yet", async () => {
    show({ items: [line], entries: [] });
    await type("Typed");
    fireEvent.keyDown(screen.getByTestId("chat-chip-model"), { key: "Enter" });
    fireEvent.click((await screen.findAllByTestId("chat-menu-model-item"))[1]);
    expect(screen.getByTestId("sw-chat-said")).toHaveTextContent(SW_NO_MODEL);
    fireEvent.keyDown(screen.getByTestId("chat-chip-mode"), { key: "Enter" });
    fireEvent.click((await screen.findAllByTestId("chat-menu-mode-item"))[1]);
    expect(screen.getByTestId("sw-chat-said")).toHaveTextContent(SW_NO_MODE);
    expect(screen.getByTestId("chat-input")).toHaveValue("Typed");
  });

  // @covers FR-01.01
  it("sends to the change's message route, empties the field and shows sw's sentence", async () => {
    show({ items: [line], entries: [] });
    await screen.findByTestId("chat-input");
    const posts = answering(200, { message: said });
    const field = await type("Make it blue");
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(await screen.findByTestId("sw-chat-said")).toHaveTextContent(said);
    expect(field).toHaveValue("");
    expect(posts()).toHaveLength(1);
    expect(posts()[0][0]).toBe("/api/external/projects/p/sw-changes/one/message");
    expect(JSON.parse(String(posts()[0][1]?.body))).toEqual({ text: "Make it blue" });
  });

  // @covers FR-01.01
  it("keeps the text and shows the refusal word for word", async () => {
    show({ items: [line], entries: [] });
    await screen.findByTestId("chat-input");
    const refusal = "A run is working on this change; give the message when it is idle";
    answering(409, { error: refusal });
    const field = await type("Make it blue");
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(await screen.findByRole("alert")).toHaveTextContent(refusal);
    expect(field).toHaveValue("Make it blue");
  });

  // @covers FR-01.01
  it("shows his delivered message as his own bubble", async () => {
    show({ items: [{ kind: "user", id: "sw-turn-1", text: "Make it blue", ts: 0 }], entries: [] });
    const row = await screen.findByTestId("chat-user");
    expect(row.querySelector(".chat-bubble")).toHaveTextContent(/^Make it blue$/);
    expect(row.querySelector("button")).toBeNull();
  });
});
