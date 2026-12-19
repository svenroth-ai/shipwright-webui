/*
 * ChatPane with a controllable socket (FR-01.86: AC-2, AC-3, AC-9, AC-10, AC-12, E-3, E-4, E-5, E-10, E-11).
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatClientFrame, ChatItem, ChatMeta } from "../../types/chatWire";
import { INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const meta = (status: ChatMeta["status"] = "idle", over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t1", status, model: null, mode: null, sessionId: null, unknownLines: 0, ...over });
const state = (items: ChatItem[] = [], m: ChatMeta = meta(), over: Partial<ChatState> = {}): ChatState => ({ ...INITIAL_CHAT_STATE, ready: true, meta: m, items, ...over });
const sent: ChatClientFrame[] = [];
const setSock = (s: Partial<ChatSocket> & { state: ChatState }) => {
  sock.current = { connection: "open", refusal: null, send: (f) => { sent.push(f); return true; }, retry: vi.fn(), ...s };
};
const props = { taskId: "t1", taskState: "draft", active: true, settingChanged: false, onUnsupported: vi.fn() };
const view = () => render(<ChatPane {...props} />);
const user = (id: string, text: string, queued = false, clientId?: string): ChatItem => ({ kind: "user", id, text, ts: 0, ...(queued ? { queued } : {}), ...(clientId ? { clientId } : {}) });
const lastClientId = (): string => (sent.at(-1) as { clientId: string }).clientId;

beforeEach(() => { sent.length = 0; vi.clearAllMocks(); });

describe("conversation (AC-2, AC-9)", () => {
  // @covers FR-01.86
  it("renders the bubble, the full-width reply and the activity line, including still-pending cards after a reload", () => {
    setSock({ state: state([
      user("u1", "hello"),
      { kind: "tool", id: "t", name: "Read", input: { file_path: "a.ts" }, status: "done" },
      { kind: "assistant_text", id: "a1", text: "Hi **there**", done: true },
      { kind: "permission", id: "req:1", toolName: "Write", input: { file_path: "x.txt" }, state: "pending" },
      { kind: "question", id: "req:2", questions: [{ question: "Colour?", options: [{ label: "Red" }] }], state: "pending" },
    ]) });
    view();
    expect(screen.getByTestId("chat-user")).toHaveTextContent("hello");
    expect(screen.getByTestId("chat-text")).toHaveTextContent("Hi there");
    expect(screen.getByTestId("chat-activity")).toHaveTextContent("Read a.ts");
    expect(screen.getAllByTestId("chat-permission-card")).toHaveLength(1); // exactly one card, above the field
    expect(screen.getByTestId("chat-question-card")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("only the oldest pending permission shows, and once decided the feed carries a muted outcome line instead", () => {
    const two: ChatItem[] = [
      { kind: "permission", id: "req:1", toolName: "Write", input: { file_path: "one.txt" }, state: "pending" },
      { kind: "permission", id: "req:2", toolName: "Write", input: { file_path: "two.txt" }, state: "pending" },
    ];
    setSock({ state: state(two) });
    const { rerender } = view();
    expect(screen.getByTestId("chat-permission-preview")).toHaveTextContent("one.txt");
    setSock({ state: state([{ ...(two[0] as ChatItem), state: "allowed" } as ChatItem, two[1]!]) });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-permission-preview")).toHaveTextContent("two.txt");
    expect(screen.getByTestId("chat-activity")).toHaveTextContent("Allowed: Wrote one.txt");
  });

  // @covers FR-01.86
  it("a card acts through the socket with the item id", () => {
    setSock({ state: state([{ kind: "permission", id: "req:1", toolName: "Write", input: {}, state: "pending" }]) });
    view();
    fireEvent.click(screen.getByTestId("chat-permission-allow"));
    expect(sent).toEqual([{ type: "permission", id: "req:1", decision: "allow" }]);
  });

  // @covers FR-01.86
  it("before the current snapshot nothing can act, and a notice says the connection is gone while disconnected", () => {
    setSock({ connection: "disconnected", state: state([{ kind: "permission", id: "req:1", toolName: "Write", input: {}, state: "pending" }], meta(), { ready: false }) });
    view();
    expect(screen.getByTestId("chat-disconnected")).toBeInTheDocument();
    expect(screen.getByTestId("chat-permission-allow")).toBeDisabled();
    expect(screen.getByTestId("chat-send")).toBeDisabled();
  });
});

describe("a message is sent when the server says so (E-4)", () => {
  const typeAndSend = (text: string) => {
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: text } });
    fireEvent.click(screen.getByTestId("chat-send"));
  };

  // @covers FR-01.86
  it("the draft stays until the matching user item arrives, then clears", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    expect(sent).toEqual([{ type: "send", text: "hello", clientId: lastClientId() }]);
    expect(lastClientId()).toMatch(/^[A-Za-z0-9-]{1,64}$/);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    expect(screen.getByTestId("chat-send")).toBeDisabled(); // in flight
    setSock({ state: state([user("u1", "hello", false, lastClientId())]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
  });

  // @covers FR-01.86
  it("another socket sending the same text does not acknowledge this send (R-5)", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ state: state([user("u9", "hello", false, "another-socket")]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    expect(screen.getByTestId("chat-send")).toBeDisabled(); // still waiting for ITS item
    setSock({ state: state([user("u9", "hello", false, "another-socket"), user("u10", "hello", false, lastClientId())]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
  });

  // @covers FR-01.86
  it("text typed after Send survives the acknowledgement (R-5)", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "hello and then" } });
    setSock({ state: state([user("u1", "hello", false, lastClientId())]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe(" and then");
  });

  // @covers FR-01.86
  it("an image-only message is acknowledged by its id too (R-5)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ path: "/p/pasted-1.png", kind: "image/png" }), { status: 200 })));
    setSock({ state: state() });
    const { rerender } = view();
    fireEvent.change(screen.getByTestId("chat-file-input"), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    await waitFor(() => expect(screen.getByTestId("chat-send")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(sent.at(-1)).toMatchObject({ type: "send", text: "", images: ["/p/pasted-1.png"] });
    setSock({ state: state([{ ...user("u1", "", false, lastClientId()), images: ["pasted-1.png"] } as ChatItem]) });
    rerender(<ChatPane {...props} />);
    expect(screen.queryAllByTestId("chat-thumb-remove")).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  // @covers FR-01.86
  it("an error frame while the send is in flight keeps the draft and shows the reason in words", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ state: state([], meta(), { lastError: { code: "folder_not_trusted", message: "x", nonce: 1 } }) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("does not trust this folder");
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
  });

  // @covers FR-01.86
  it("a close while the send is in flight keeps the draft and says so", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ connection: "disconnected", state: state() });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("connection was lost");
  });

  // @covers FR-01.86
  it("a send that cannot go out says so and keeps the draft", () => {
    setSock({ send: () => false, state: state() });
    view();
    typeAndSend("hello");
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("Not connected");
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
  });

  // @covers FR-01.86
  it("already_decided and unknown_item are handled quietly (another tab answered)", () => {
    setSock({ state: state([], meta(), { lastError: { code: "already_decided", message: "x", nonce: 1 } }) });
    view();
    expect(screen.queryByTestId("chat-problem")).toBeNull();
  });

  // @covers FR-01.86
  it("a message typed during a running turn is sent and marked as waiting (server queued flag)", () => {
    setSock({ state: state([user("u1", "first"), user("u2", "second", true)], meta("running")) });
    view();
    expect(screen.getByTestId("chat-queued")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "third" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(sent).toEqual([{ type: "send", text: "third", clientId: lastClientId() }]);
  });
});

describe("refusals and ends (AC-10, E-3, E-10, E-11)", () => {
  // @covers FR-01.86
  it("a refusal of the upgrade is stated in plain words with Try again instead of an empty chat", () => {
    const retry = vi.fn();
    setSock({ connection: "refused", refusal: { code: "folder_not_trusted", text: "Claude does not trust this folder yet.", final: true }, retry, state: INITIAL_CHAT_STATE });
    view();
    expect(screen.getByTestId("chat-refusal")).toHaveTextContent("does not trust this folder");
    expect(screen.queryByTestId("chat-composer")).toBeNull();
    fireEvent.click(screen.getByTestId("chat-retry"));
    expect(retry).toHaveBeenCalled();
  });

  // @covers FR-01.86
  it.each([
    ["terminal_session_running", "terminal is running"],
    ["task_done", "closed"],
    ["cli_not_found", "not installed"],
    ["chat_cli_unsupported", "too old"],
    ["chat_disabled", "switched off"],
  ] as const)("a start refusal %s shows its text", (code, part) => {
    setSock({ state: state([], meta(), { lastError: { code, message: "x", nonce: 1 } }) });
    view();
    expect(screen.getByTestId("chat-problem")).toHaveTextContent(part);
  });

  // @covers FR-01.86
  it("terminal_session_running offers to stop that terminal through the existing stop route", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    setSock({ state: state([], meta(), { lastError: { code: "terminal_session_running", message: "x", nonce: 1 } }) });
    view();
    fireEvent.click(screen.getByTestId("chat-stop-terminal"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/terminal/t1/close", { method: "POST" }));
    await waitFor(() => expect(screen.queryByTestId("chat-problem")).toBeNull());
  });

  // @covers FR-01.86
  it("a closed task says so and the field cannot send", () => {
    setSock({ state: state() });
    render(<ChatPane {...props} taskState="done" />);
    expect(screen.getByTestId("chat-task-done")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "x" } });
    expect(screen.getByTestId("chat-send")).toBeDisabled();
  });

  // @covers FR-01.86
  it("an ended chat shows its reason in words and the field stays usable", () => {
    setSock({ state: state([], meta("ended", { endedReason: "stopped" })) });
    view();
    expect(screen.getByTestId("chat-ended")).toHaveTextContent("chat session was stopped");
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "again" } });
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
  });

  // @covers FR-01.86
  it("the ended notice goes as soon as the chat is no longer ended, even when it skipped the running state", () => {
    setSock({ state: state([], meta("ended", { endedReason: "stopped" })) });
    const { rerender } = view();
    expect(screen.getByTestId("chat-ended")).toBeInTheDocument();
    setSock({ state: state([], meta("idle")) });
    rerender(<ChatPane {...props} />);
    expect(screen.queryByTestId("chat-ended")).toBeNull();
  });

  // @covers FR-01.86
  it("a changed setting asks for a reload and does not swap the pane", () => {
    setSock({ state: state() });
    render(<ChatPane {...props} settingChanged />);
    expect(screen.getByTestId("chat-setting-changed")).toHaveTextContent("Reload");
    expect(screen.getByTestId("chat-pane")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it.each(["assistant_task", "codex_task"] as const)("the engine's %s answer sends the page back to the terminal", (code) => {
    setSock({ state: state([], meta(), { lastError: { code, message: "x", nonce: 1 } }) });
    view();
    expect(props.onUnsupported).toHaveBeenCalledTimes(1);
  });
});

describe("layout fences (AC-12)", () => {
  const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "styles", "chat.css"), "utf8");

  // @covers FR-01.86
  it("the scroller is a column-flex container with its own overflow and carries [&>*]:shrink-0", () => {
    setSock({ state: state() });
    view();
    expect(screen.getByTestId("chat-feed").className).toContain("[&>*]:shrink-0");
    expect(css).toMatch(/\.chat-feed \{[^}]*flex-direction: column;[^}]*overflow-y: auto/);
    expect(css).toMatch(/\.chat-feed > \* \{ flex-shrink: 0; \}/);
  });

  // @covers FR-01.86
  it("feed and field sit in a reading column of at most 900 px, controls are 44 px on touch, and the sheet uses tokens only", () => {
    expect(css).toMatch(/\.markdown-body \.chat-codeblock > pre code\.hljs \{[^}]*background: transparent/);
    expect(css).toMatch(/\.markdown-body \.chat-codeblock > pre \{ margin: 0; padding: 12px;[^}]*background: transparent/); // beats `.markdown-body pre` // one dark block, no inner band
    expect(css).toMatch(/\.chat-column \{[^}]*max-width: 900px/);
    expect(css).toMatch(/\.chat-dock > \* \{[^}]*max-width: 900px/);
    expect(css).toMatch(/@media \(max-width: 640px\), \(pointer: coarse\) \{[\s\S]*\.chat-icon-btn \{ width: 44px; height: 44px; \}/);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    const sizes = Array.from(css.matchAll(/font-size: (\d+)px/g)).map((m) => m[1]);
    for (const s of sizes) expect(["12", "14", "16"]).toContain(s);
  });

  // @covers FR-01.86
  it("motion is only layered under no-preference, so reduced motion shows the final state", () => {
    const animated = css.split("\n").filter((l) => /animation:|transition:/.test(l));
    expect(animated.length).toBeGreaterThan(0);
    for (const line of animated) {
      if (line.includes("prefers-reduced-motion: no-preference")) continue; // a one-line block
      const before = css.slice(0, css.indexOf(line));
      const lastMedia = before.lastIndexOf("@media (prefers-reduced-motion: no-preference)");
      expect(lastMedia).toBeGreaterThanOrEqual(0);
      expect(before.slice(lastMedia).split("}").length - 1).toBeLessThanOrEqual(1); // still inside that media block
    }
  });
});
