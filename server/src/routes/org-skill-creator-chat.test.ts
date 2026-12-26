import { describe, expect, it, vi } from "vitest";
import { CreatorChatManager, type CreatorState, type CreatorTurn } from "./org-skill-creator-chat.js";
import type { ChatServerFrame } from "../chat/chat-types.js";

const empty = { revision: 3, messages: [] };
const final: CreatorState = { revision: 4, messages: [{ role: "user", text: "Describe the report" }, { role: "assistant", text: "Which reports?" }] };
const source = { assistantId: "planner", learnings: [{ line: 3, hash: "1234567890abcdef" }] };
const event = (value: object) => "LW_CREATOR " + JSON.stringify(value);

function harness(initial: CreatorState = empty) {
  let stream!: (line: string) => void;
  let settle!: (draft: CreatorState | null) => void;
  const turn = vi.fn((_request: CreatorTurn, emit: (line: string) => void, _signal: AbortSignal) => {
    stream = emit;
    return new Promise<CreatorState | null>(resolve => { settle = resolve; });
  });
  const cancel = vi.fn(async () => true);
  const manager = new CreatorChatManager({ turn, cancel, canStart: () => true });
  const id = manager.open(initial, { source })!;
  return { manager, id, turn, cancel, emit: (line: string) => stream(line), settle: (state: CreatorState | null) => settle(state) };
}

// @covers FR-01.84
describe("native creator chat", () => {
  it("uses the shared reducer and maintains the active turn through socket reconnect", async () => {
    const { manager, id, turn, cancel, emit, settle } = harness();
    const frames: ChatServerFrame[] = [];
    const first = await manager.attachWhenReady(id, frame => frames.push(frame));
    expect(await manager.handle(id, { type: "send", clientId: "c-one", text: "Describe the report", creator: { revision: 3 } }, first.session)).toBeNull();
    expect(turn).toHaveBeenCalledExactlyOnceWith({ action: "nativeTurn", mode: "chat", revision: 3, source, message: "Describe the report" }, expect.any(Function), expect.any(AbortSignal));
    emit(event({ type: "system", subtype: "status", status: "drafting" }));
    emit(event({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Which" } } }));
    expect(first.session.items).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "assistant_text", text: "Which" })]));
    first();
    const connected = await manager.attachWhenReady(id, frame => frames.push(frame));
    expect(connected.session).toBe(first.session);
    expect(connected.session.meta().status).toBe("running");
    expect(await manager.handle(id, { type: "send", clientId: "c-one", text: "Describe the report", creator: { revision: 3 } }, connected.session)).toBeNull();
    expect((await manager.handle(id, { type: "send", clientId: "c-two", text: "Another", creator: { revision: 3 } }, connected.session))?.code).toBe("turn_running");
    expect(turn).toHaveBeenCalledTimes(1);
    await manager.handle(id, { type: "stop" }, connected.session);
    expect(cancel).toHaveBeenCalledWith(3);
    expect(manager.running).toBe(true);
    settle(final);
    await vi.waitFor(() => expect(manager.running).toBe(false));
    expect(connected.session.items).toEqual([expect.objectContaining({ kind: "user", clientId: "c-one", text: "Describe the report" }), expect.objectContaining({ kind: "assistant_text", text: "Which reports?", done: true })]);
    expect(connected.session.meta().status).toBe("idle");
    connected();
  });

  it("rejects unrelated controls and requires explicit consent for research and recovery", async () => {
    const first = harness({ ...empty, candidate: "Report design", pendingAction: { kind: "research", topic: "Report design", revision: 3 }, outcome: "clarifying", restartRequired: true });
    const attached = await first.manager.attachWhenReady(first.id, () => undefined);
    expect((await first.manager.handle(first.id, { type: "set_mode", mode: "bypassPermissions" }, attached.session))?.code).toBe("invalid_frame");
    expect((await first.manager.handle(first.id, { type: "send", text: "Continue" }, attached.session))?.code).toBe("invalid_frame");
    expect(first.manager.confirmResearch(first.id, 3, "Report design")).toBe(false);
    await first.manager.handle(first.id, { type: "send", text: "Continue", creator: { revision: 3, restart: true } }, attached.session);
    expect(first.turn).toHaveBeenCalledWith(expect.objectContaining({ restart: true }), expect.any(Function), expect.any(AbortSignal));
    first.settle(null);
    await vi.waitFor(() => expect(first.manager.running).toBe(false));
    expect((await first.manager.handle(first.id, { type: "send", text: "Again" }, attached.session))?.code).toBe("session_ended");
    attached();
    const second = harness({ ...empty, candidate: "Report design", pendingAction: { kind: "research", topic: "Report design", revision: 3 }, outcome: "clarifying" });
    expect(second.manager.confirmResearch("another-id", 3, "Report design")).toBe(false);
    expect(second.manager.confirmResearch(second.id, 2, "Report design")).toBe(false);
    expect(second.manager.confirmResearch(second.id, 3, "Other topic")).toBe(false);
    expect(second.manager.confirmResearch(second.id, 3, "Report design")).toBe(true);
    expect(second.turn).toHaveBeenCalledWith(expect.objectContaining({ researchTopic: "Report design" }), expect.any(Function), expect.any(AbortSignal));
    second.settle(final);
    await vi.waitFor(() => expect(second.manager.running).toBe(false));
  });
});

// @covers FR-01.84
it("binds a reference to just the intended revision and message", async () => {
  const {manager,id,turn,settle} = harness();
  const attached = await manager.attachWhenReady(id,()=>undefined);
  const reference = "briefs/references/style.md";
  expect((await manager.handle(id,{ type:"send",text:"Stale",creator:{revision:2,reference} },attached.session))?.code).toBe("invalid_frame");
  expect(turn).not.toHaveBeenCalled();
  await manager.handle(id,{type:"send",text:"Review",creator:{revision:3,reference}},attached.session);
  expect(turn).toHaveBeenCalledWith(expect.objectContaining({reference,message:"Review"}),expect.any(Function), expect.any(AbortSignal));
  settle(final); await vi.waitFor(()=>expect(manager.running).toBe(false));
  await manager.handle(id,{type:"send",text:"Follow up",creator:{revision:4}},attached.session);
  expect(turn.mock.calls[1]?.[0]).not.toHaveProperty("reference");
  settle({...final,revision:5}); await vi.waitFor(()=>expect(manager.running).toBe(false)); attached();
});

// @covers FR-01.84
it("requires the current revision for every chat message and explicit build, and keeps a detached turn alive", async () => {
  const { manager, id, turn, settle, emit } = harness();
  const one = await manager.attachWhenReady(id, () => undefined);
  expect((await manager.handle(id, { type: "send", text: "yes" }, one.session))?.code).toBe("invalid_frame");
  expect(manager.confirmBuild(id, 3)).toBe(false);
  await manager.handle(id, { type: "send", text: "Plan a report", creator: { revision: 3 } }, one.session);
  emit(event({ type: "system", subtype: "status", status: "chatting" }));
  one();
  expect(manager.running).toBe(true);
  settle({ ...final, summary: { intent: "Report", capabilities: ["Summarise"], openQuestions: ["Who reads it?"] }, pendingAction: { kind: "research", topic: "Report design", revision: 4 } });
  await vi.waitFor(() => expect(manager.running).toBe(false));
  const second = await manager.attachWhenReady(id, () => undefined);
  expect(second.session).toBe(one.session);
  expect((await manager.handle(id, { type: "send", text: "yes", creator: { revision: 3 } }, second.session))?.code).toBe("invalid_frame");
  expect(manager.confirmBuild(id, 4)).toBe(false);
  await manager.handle(id, { type: "send", text: "No thanks", creator: { revision: 4 } }, second.session);
  expect(turn.mock.calls[1]?.[0]).toMatchObject({ mode: "chat", message: "No thanks", revision: 4 });
  settle({ ...final, revision: 5 });
  await vi.waitFor(() => expect(manager.running).toBe(false));
  expect(manager.confirmBuild(id, 4)).toBe(false);
  expect(manager.confirmBuild(id, 5)).toBe(true);
  expect(turn.mock.calls[2]?.[0]).toMatchObject({ mode: "build", revision: 5 });
  expect(manager.confirmBuild(id, 5)).toBe(false);
  settle({ ...final, revision: 6 });
  await vi.waitFor(() => expect(manager.running).toBe(false));
  second();
});

// @covers FR-01.84
it("keeps submitted text unacknowledged until the exact input is durable", async () => {
  const { manager, id, emit, settle } = harness();
  const frames: ChatServerFrame[] = [];
  const socket = await manager.attachWhenReady(id, frame => frames.push(frame));
  await manager.handle(id, { type: "send", clientId: "first-send", text: "Preserve this", creator: { revision: 3 } }, socket.session);
  emit(event({ type: "system", subtype: "status", status: "chatting" }));
  expect(socket.session.items).toEqual([expect.objectContaining({ kind: "user", text: "Preserve this" })]);
  expect(socket.session.items[0]).not.toHaveProperty("clientId");
  settle(null);
  await vi.waitFor(() => expect(manager.running).toBe(false));
  expect(socket.session.items).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: "user", clientId: "first-send" })]));
  expect(frames).toEqual(expect.arrayContaining([expect.objectContaining({ type: "error", clientId: "first-send" })]));
  socket();
});
