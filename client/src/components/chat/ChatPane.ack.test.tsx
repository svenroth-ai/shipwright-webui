/*
 * ChatPane: the exact send acknowledgement (R-5) and the chat Markdown context (R-1) (FR-01.86, AC-5, E-4, AC-4).
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CHAT_INBOUND_FRAME_BYTES, type ChatClientFrame, type ChatItem, type ChatMeta } from "../../types/chatWire";
import { INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import type { ChatSocket } from "./useChatSocket";

const sock: { current: ChatSocket } = { current: undefined as unknown as ChatSocket };
vi.mock("./useChatSocket", () => ({ useChatSocket: () => sock.current }));
vi.mock("../../hooks/useAutoScroll", () => ({ useAutoScroll: () => ({ isAtBottom: true, scrollToBottom: vi.fn() }) }));

import { ChatPane } from "./ChatPane";

const meta = (status: ChatMeta["status"] = "idle"): ChatMeta => ({ taskId: "t1", status, model: null, mode: null, sessionId: null, unknownLines: 0 });
const state = (items: ChatItem[] = [], over: Partial<ChatState> = {}, status: ChatMeta["status"] = "idle"): ChatState => ({ ...INITIAL_CHAT_STATE, ready: true, meta: meta(status), items, ...over });
const sent: ChatClientFrame[] = [];
const setSock = (s: { state: ChatState; connection?: ChatSocket["connection"] }) => {
  sock.current = { connection: "open", refusal: null, send: (f) => { sent.push(f); return true; }, retry: vi.fn(), ...s };
};
const props = { taskId: "t1", taskState: "draft", active: true, onUnsupported: vi.fn() };
const view = () => render(<ChatPane {...props} />);
const user = (id: string, text: string, clientId?: string): ChatItem => ({ kind: "user", id, text, ts: 0, ...(clientId ? { clientId } : {}) });
const lastClientId = (): string => (sent.at(-1) as { clientId: string }).clientId;
const typeAndSend = (text: string) => {
  fireEvent.change(screen.getByTestId("chat-input"), { target: { value: text } });
  fireEvent.click(screen.getByTestId("chat-send"));
};

beforeEach(() => { sent.length = 0; vi.clearAllMocks(); });

it.each([true,false])("requires explicit resolution of unconfirmed choices after a slow reconnect, creator %s",creator=>{
  const taskId=creator ? "creator-example" : "task-example";
  const key="chat:prelaunch:"+taskId;
  sessionStorage.setItem(key,JSON.stringify({model:"haiku",mode:"plan"}));
  setSock({state:state([],{ready:false})});
  const ui=render(<ChatPane {...props} taskId={taskId} creator={creator}/>);
  expect(sent).toEqual([]);
  setSock({state:state([],{meta:{...meta(),mode:"auto",model:"sonnet"}})});
  ui.rerender(<ChatPane {...props} taskId={taskId} creator={creator}/>);
  expect(sent).toEqual([]);
  expect(screen.getByTestId("chat-choice-unconfirmed")).toBeVisible();
  fireEvent.change(screen.getByRole("textbox",{name:"Message Claude"}),{target:{value:"Draft retained"}});
  expect(screen.getByRole("button",{name:"Send"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Apply selection"}));
  expect(sent).toEqual([{type:"set_model",model:"haiku"},{type:"set_mode",mode:"plan"}]);
  setSock({state:state([],{meta:{...meta(),mode:"plan",model:"haiku"}})});
  ui.rerender(<ChatPane {...props} taskId={taskId} creator={creator}/>);
  expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({model:"haiku",mode:"plan"});
  expect(sent).toHaveLength(2);
  expect(screen.getByRole("button",{name:"Send"})).toBeEnabled();
  // Cold server restart loses the acknowledged in-memory preference.
  setSock({state:state([],{meta:{...meta(),mode:"default",model:"sonnet"}})});
  ui.rerender(<ChatPane {...props} taskId={taskId} creator={creator}/>);
  expect(screen.getByTestId("chat-choice-unconfirmed")).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(screen.getByRole("button",{name:"Send"})).toBeDisabled();
  // A real matching process confirms and retires the prelaunch intent.
  setSock({state:state([],{meta:{...meta(),sessionId:"running-session",mode:"plan",model:"haiku"}})});
  ui.rerender(<ChatPane {...props} taskId={taskId} creator={creator}/>);
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(sent).toHaveLength(2);
});

it("does not replay a stale selection onto a resumed live process",()=>{
  const taskId="task-resumed";
  sessionStorage.setItem("chat:prelaunch:"+taskId,JSON.stringify({mode:"auto",model:"opus"}));
  setSock({state:state([],{meta:{...meta(),sessionId:"current",mode:"default",model:"claude-sonnet-5-6"}})});
  render(<ChatPane {...props} taskId={taskId}/>);
  expect(sent).toEqual([]);
  expect(screen.queryByRole("button",{name:"Apply selection"})).toBeNull();
  expect(screen.getByTestId("chat-chip-mode")).toHaveAccessibleName("Permission mode: Ask before edits");
  fireEvent.change(screen.getByTestId("chat-input"),{target:{value:"Draft retained"}});
  expect(screen.getByTestId("chat-send")).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Use current"}));
  expect(screen.getByTestId("chat-send")).toBeEnabled();
  expect(sent).toEqual([]);
  expect(sessionStorage.getItem("chat:prelaunch:"+taskId)).toBeNull();
});

it("does not carry a former scope's draft or tool evidence into the new chat",()=>{
  setSock({state:state([],{meta:{...meta(),sessionId:"first",toolAccess:{restricted:false,tools:["mcp__first__sample"]}}})});
  const ui=render(<ChatPane {...props} taskId="first"/>);
  fireEvent.click(screen.getByText("Tools",{exact:true}));
  expect(screen.getByText("mcp__first__sample")).toBeVisible();
  fireEvent.change(screen.getByTestId("chat-input"),{target:{value:"Former scope draft"}});
  setSock({state:state([],{ready:false})});
  ui.rerender(<ChatPane {...props} taskId="second"/>);
  expect(screen.queryByText("mcp__first__sample")).toBeNull();
  expect(screen.getByTestId("chat-input")).toHaveValue("");
  expect(sent).toEqual([]);
});

it("requires the operator to resolve a saved managed choice against a resumed process",()=>{
  const selection={model:"claude-haiku-5-5",mode:"plan" as const};
  const onChange=vi.fn();
  const conversation={assistantId:"editor",assistantName:"Editor",choices:{
    models:[selection.model,"claude-sonnet-5-6"],modes:["default" as const,"plan" as const],selection,onChange,
  }};
  setSock({state:state([],{meta:{...meta(),sessionId:"current",model:"claude-sonnet-5-6",mode:"default"}})});
  render(<ChatPane {...props} conversation={conversation} creatorInitialDraft="Draft retained"/>);
  expect(screen.getByTestId("chat-managed-choice-mismatch")).toHaveTextContent("Claude confirmed Sonnet 5.6");
  expect(screen.getByRole("button",{name:"Send"})).toBeDisabled();
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button",{name:"Use selected"}));
  expect(screen.getByRole("button",{name:"Send"})).toBeEnabled();
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  expect(sent).toEqual([expect.objectContaining({type:"send",text:"Draft retained",assistantOptions:selection})]);
});

it("returns only a completed latest reply as a focus suggestion via explicit selection",()=>{
  const onUseSuggestion=vi.fn();
  const reply:ChatItem={kind:"assistant_text",id:"a",text:"Check plain language.",done:true};
  const initial=[user("u","Help me refine."),reply];
  setSock({state:state(initial,{}, "running")});
  const ui=render(<ChatPane {...props} onUseSuggestion={onUseSuggestion}/>);
  expect(screen.queryByRole("button",{name:"Use reply as focus"})).toBeNull();
  setSock({state:state(initial)});
  ui.rerender(<ChatPane {...props} onUseSuggestion={onUseSuggestion}/>);
  expect(onUseSuggestion).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Use reply as focus"}));
  expect(onUseSuggestion).toHaveBeenCalledWith(reply.text);
  setSock({state:state([...initial,user("next","Refine further")])});
  ui.rerender(<ChatPane {...props} onUseSuggestion={onUseSuggestion}/>);
  expect(screen.queryByRole("button",{name:"Use reply as focus"})).toBeNull();
});

it("does not offer a structured review action on ordinary prose",()=>{
  const onUseSuggestion=vi.fn();
  const userItem=user("u","Review selections");
  const reply:ChatItem={kind:"assistant_text",id:"a",text:"Ask me for the summary.",done:true};
  const options={...props,onUseSuggestion,suggestionLabel:"Open review summary",canUseSuggestion:(text:string)=>text.includes("```json")};
  setSock({state:state([userItem,reply])});
  const ui=render(<ChatPane {...options}/>);
  expect(screen.queryByRole("button",{name:"Open review summary"})).toBeNull();
  const structured={...reply,text:'```json\n[]\n```'};
  setSock({state:state([userItem,structured])});
  ui.rerender(<ChatPane {...options}/>);
  fireEvent.click(screen.getByRole("button",{name:"Open review summary"}));
  expect(onUseSuggestion).toHaveBeenCalledWith(structured.text);
});

describe("managed retries",()=>{
  const original={model:"claude-sonnet-5-6",mode:"dontAsk" as const};
  const changed={model:"claude-haiku-5-5",mode:"plan" as const};
  const clientId="114560b1-32ab-4281-a921-123456789abc";
  const recovery={clientId,text:"Review",assistantOptions:original};
  const conversation={assistantId:"editor",assistantName:"Editor",choices:{
    models:[original.model,changed.model],modes:[original.mode,changed.mode],selection:changed,onChange:vi.fn(),
  }};
  // @covers FR-01.88
  it("shows and locks the exact pair on an uncertain retry, allowing a different selection on edits",()=>{
    setSock({state:state()});
    render(<ChatPane {...props} conversation={conversation} creatorRecovery={recovery} creatorInitialDraft="Review"/>);
    const model=screen.getByTestId("chat-chip-model"),mode=screen.getByTestId("chat-chip-mode");
    expect(model).toHaveAccessibleName("Model: Sonnet 5.6");
    expect(mode).toHaveAccessibleName("Permission mode: Discuss only");
    expect(model).toBeDisabled();
    expect(mode).toBeDisabled();
    const edit=(value:string)=>fireEvent.change(screen.getByTestId("chat-input"),{target:{value}});
    edit("Review again");
    expect(model).toBeEnabled();
    expect(mode).toBeEnabled();
    expect(model).toHaveAccessibleName("Model: Haiku 5.5");
    expect(mode).toHaveAccessibleName("Permission mode: Plan mode");
    edit("  Review\n");
    expect(model).toBeDisabled();
    expect(mode).toBeDisabled();
    expect(sent).toHaveLength(0);
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(sent).toEqual([{type:"send",text:"Review",clientId,assistantOptions:original}]);
  });
  // @covers FR-01.88
  it("blocks a revoked retry and gives edited text a new id and current choices",()=>{
    setSock({state:state()});
    const limited={...conversation,choices:{...conversation.choices,models:[changed.model]}};
    render(<ChatPane {...props} conversation={limited} creatorRecovery={recovery} creatorInitialDraft="Review"/>);
    expect(screen.getByTestId("chat-retry-unavailable")).toBeVisible();
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    expect(sent).toHaveLength(0);
    typeAndSend("Edited");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({type:"send",text:"Edited",assistantOptions:changed});
    expect(lastClientId()).not.toBe(clientId);
  });
  // @covers FR-01.88
  it("retains an omitted selection on a legacy retry",()=>{
    setSock({state:state()});
    render(<ChatPane {...props} conversation={conversation} creatorRecovery={{clientId,text:"Review"}} creatorInitialDraft="Review"/>);
    expect(screen.getByText("Original default")).toBeVisible();
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(sent).toEqual([{type:"send",text:"Review",clientId}]);
  });
});

describe("a send is acknowledged by its own id (R-5)", () => {
  // @covers FR-01.86
  it("another socket sending the same text does not acknowledge this send (R-5)", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ state: state([user("u9", "hello", "another-socket")]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    expect(screen.getByTestId("chat-send")).toBeDisabled(); // still waiting for ITS item
    setSock({ state: state([user("u9", "hello", "another-socket"), user("u10", "hello", lastClientId())]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
  });

  // @covers FR-01.86
  it("text typed after Send survives the acknowledgement (R-5)", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "hello and then" } });
    setSock({ state: state([user("u1", "hello", lastClientId())]) });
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
    setSock({ state: state([{ ...user("u1", "", lastClientId()), images: ["pasted-1.png"] } as ChatItem]) });
    rerender(<ChatPane {...props} />);
    expect(screen.queryAllByTestId("chat-thumb-remove")).toHaveLength(0);
    vi.unstubAllGlobals();
  });
});

describe("everything Claude writes is under the chat Markdown context (R-1)", () => {
  // @covers FR-01.86
  it("a plan with a remote image and a fenced code block shows a link, no <img>, and a copy button", () => {
    const plan = ["Plan", "", "![shot](https://example.com/p.png)", "", "```ts", "const a = 1;", "```"].join("\n");
    setSock({ state: state([{ kind: "plan", id: "req:9", plan, input: {}, state: "pending" }]) });
    view();
    const card = screen.getByTestId("chat-plan-card");
    expect(card.querySelector("img")).toBeNull();
    expect(card.querySelector("a[href='https://example.com/p.png']")).not.toBeNull();
    expect(within(card).getByTestId("chat-code-copy")).toBeInTheDocument();
  });
});

describe("a send whose acknowledgement was lost (C-1)", () => {
  // @covers FR-01.86
  it("send, close, then a snapshot carrying the client id: the draft is consumed and the warning is gone", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    const id = lastClientId();
    setSock({ connection: "disconnected", state: state() });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("connection was lost");
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    setSock({ state: state([user("u1", "hello", id)]) }); // the server delivered it after all; this is the new socket's snapshot
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByTestId("chat-problem")).toBeNull();
  });

  // @covers FR-01.86
  it("an unrelated error frame (a card action) leaves the send pending", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ state: state([], { lastError: { code: "unknown_item", message: "x", nonce: 1 } }) });
    rerender(<ChatPane {...props} />);
    setSock({ state: state([], { lastError: { code: "not_running", message: "x", nonce: 2 } }) });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-send")).toBeDisabled(); // still in flight
    setSock({ state: state([user("u1", "hello", lastClientId())]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
  });

  // @covers FR-01.86
  it("an error frame with the send's own id keeps the draft and shows the warning", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    setSock({ state: state([], { lastError: { code: "folder_not_trusted", message: "x", nonce: 1, clientId: lastClientId() } }) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("does not trust this folder");
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
  });
});

describe("the first connect is not a lost connection (C-4)", () => {
  // @covers FR-01.86
  it("while first connecting the pane says Connecting, not Connection lost", () => {
    setSock({ connection: "connecting", state: INITIAL_CHAT_STATE });
    view();
    expect(screen.getByTestId("chat-connecting")).toHaveTextContent("Connecting");
    expect(screen.queryByTestId("chat-disconnected")).toBeNull();
  });

  // @covers FR-01.86
  it("a connection that existed and was lost says Connection lost", () => {
    setSock({ state: state() });
    const { rerender } = view();
    expect(screen.queryByTestId("chat-connecting")).toBeNull();
    setSock({ connection: "disconnected", state: state() });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-disconnected")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-connecting")).toBeNull();
  });
});

describe("a duplicate first message is not invited (D-1)", () => {
  const lose = (rerender: (ui: React.ReactElement) => void, status: ChatMeta["status"] = "idle") => {
    setSock({ connection: "disconnected", state: state() });
    rerender(<ChatPane {...props} />);
    setSock({ state: state([], {}, status) }); // reconnected: a snapshot without the message
    rerender(<ChatPane {...props} />);
  };

  // @covers FR-01.86
  it("while the chat starts or runs, an unchanged draft cannot be sent again and the notice says to wait", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    lose(rerender, "starting");
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("may still be receiving your message");
    setSock({ state: state([], {}, "running") });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "hello, edited" } }); // a changed draft is a new message
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
  });

  // @covers FR-01.86
  it("when the status settles without the id, Send returns and a re-send of the unchanged draft reuses the SAME client id", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    const first = lastClientId();
    lose(rerender, "starting");
    setSock({ state: state([], {}, "idle") });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("send it again");
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(lastClientId()).toBe(first);
    expect(sent).toHaveLength(2);
  });

  // @covers FR-01.86
  it("an edited draft gets a new client id", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    const first = lastClientId();
    lose(rerender, "idle");
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "hello again" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(lastClientId()).not.toBe(first);
  });
});

describe("a message the server refuses before it can read the id (D-2)", () => {
  // @covers FR-01.86
  it.each(["frame_too_large", "invalid_frame"] as const)("an error %s without an id frees Send and keeps the text", (code) => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    setSock({ state: state([], { lastError: { code, message: "x", nonce: 1 } }) });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("hello");
  });

  // @covers FR-01.86
  it("a frame over the server's limit is refused on the page: nothing is sent, nothing is pending", () => {
    setSock({ state: state() });
    view();
    typeAndSend("x".repeat(CHAT_INBOUND_FRAME_BYTES + 10));
    expect(sent).toHaveLength(0);
    expect(screen.getByTestId("chat-problem")).toHaveTextContent("too large");
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
  });
});

describe("late acceptance is reconciled (F-1, F-2)", () => {
  // @covers FR-01.86
  it("unconfirmed send, status starting, then the user item with its id arrives: the hold lifts and the draft is cleared", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    const id = lastClientId();
    setSock({ connection: "disconnected", state: state() });
    rerender(<ChatPane {...props} />);
    setSock({ state: state([], {}, "starting") });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    setSock({ state: state([user("u1", "hello", id)], {}, "running") });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByTestId("chat-problem")).toBeNull();
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "next" } });
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
  });

  // @covers FR-01.86
  it("a parse error without an id frees Send at once but keeps the id: a later user item with it consumes the draft", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    const id = lastClientId();
    setSock({ state: state([], { lastError: { code: "invalid_frame", message: "x", nonce: 1 } }) });
    rerender(<ChatPane {...props} />);
    expect(screen.getByTestId("chat-send")).not.toBeDisabled();
    setSock({ state: state([user("u1", "hello", id)]) });
    rerender(<ChatPane {...props} />);
    expect((screen.getByTestId("chat-input") as HTMLTextAreaElement).value).toBe("");
  });

  // @covers FR-01.86
  it("after a parse error an unchanged re-send reuses the same id", () => {
    setSock({ state: state() });
    const { rerender } = view();
    typeAndSend("hello");
    const id = lastClientId();
    setSock({ state: state([], { lastError: { code: "invalid_frame", message: "x", nonce: 1 } }) });
    rerender(<ChatPane {...props} />);
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(lastClientId()).toBe(id);
  });
});


// @covers FR-01.86
it("shows ordinary chat startup before cancel start becomes available", () => {
  setSock({ state: state([], {}, "starting") });
  const { rerender } = view();
  expect(screen.getByTestId("chat-starting")).toHaveTextContent("Starting Claude Code");
  expect(screen.getByRole("button", { name: "Starting" })).toBeDisabled();
  setSock({ state: state([], {}, "running") });
  rerender(<ChatPane {...props} />);
  expect(screen.queryByTestId("chat-starting")).not.toBeInTheDocument();
});

// @covers FR-01.84
it("clears only the restored creator input confirmed after reconnect", () => {
  setSock({ state: state() });
  const creatorProps = { ...props, creator: true, creatorInitialDraft: "saved input" };
  const { rerender } = render(<ChatPane {...creatorProps} />);
  expect(screen.getByLabelText("Message Claude")).toHaveValue("saved input");
  rerender(<ChatPane {...creatorProps} creatorReconciledText="saved input" />);
  expect(screen.getByLabelText("Message Claude")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("Message Claude"), { target: { value: "another input" } });
  rerender(<ChatPane {...creatorProps} creatorReconciledText="earlier input" />);
  expect(screen.getByLabelText("Message Claude")).toHaveValue("another input");
});
