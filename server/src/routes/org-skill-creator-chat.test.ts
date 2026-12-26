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
  const turn = vi.fn((_request: CreatorTurn, emit: (line: string) => void) => {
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
    expect(await manager.handle(id, { type: "send", clientId: "c-one", text: "Describe the report" }, first.session)).toBeNull();
    expect(turn).toHaveBeenCalledExactlyOnceWith({ action: "nativeTurn", revision: 3, source, message: "Describe the report" }, expect.any(Function));
    emit(event({ type: "system", subtype: "status", status: "drafting" }));
    emit(event({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Which" } } }));
    expect(first.session.items).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "assistant_text", text: "Which" })]));
    first();
    const connected = await manager.attachWhenReady(id, frame => frames.push(frame));
    expect(connected.session).toBe(first.session);
    expect(connected.session.meta().status).toBe("running");
    expect(await manager.handle(id, { type: "send", clientId: "c-one", text: "Describe the report" }, connected.session)).toBeNull();
    expect((await manager.handle(id, { type: "send", clientId: "c-two", text: "Another" }, connected.session))?.code).toBe("turn_running");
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
    const first = harness({ ...empty, candidate: "Report design", outcome: "clarifying", restartRequired: true });
    const attached = await first.manager.attachWhenReady(first.id, () => undefined);
    expect((await first.manager.handle(first.id, { type: "set_mode", mode: "bypassPermissions" }, attached.session))?.code).toBe("invalid_frame");
    expect((await first.manager.handle(first.id, { type: "send", text: "Continue" }, attached.session))?.code).toBe("invalid_frame");
    expect(first.manager.confirmResearch(first.id, 3, "Report design")).toBe(false);
    await first.manager.handle(first.id, { type: "send", text: "Continue", creator: { revision: 3, restart: true } }, attached.session);
    expect(first.turn).toHaveBeenCalledWith(expect.objectContaining({ restart: true }), expect.any(Function));
    first.settle(null);
    await vi.waitFor(() => expect(first.manager.running).toBe(false));
    expect((await first.manager.handle(first.id, { type: "send", text: "Again" }, attached.session))?.code).toBe("session_ended");
    attached();
    const second = harness({ ...empty, candidate: "Report design", outcome: "clarifying" });
    expect(second.manager.confirmResearch("another-id", 3, "Report design")).toBe(false);
    expect(second.manager.confirmResearch(second.id, 2, "Report design")).toBe(false);
    expect(second.manager.confirmResearch(second.id, 3, "Other topic")).toBe(false);
    expect(second.manager.confirmResearch(second.id, 3, "Report design")).toBe(true);
    expect(second.turn).toHaveBeenCalledWith(expect.objectContaining({ researchTopic: "Report design" }), expect.any(Function));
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
  expect(turn).toHaveBeenCalledWith(expect.objectContaining({reference,message:"Review"}),expect.any(Function));
  settle(final); await vi.waitFor(()=>expect(manager.running).toBe(false));
  await manager.handle(id,{type:"send",text:"Follow up"},attached.session);
  expect(turn.mock.calls[1]?.[0]).not.toHaveProperty("reference");
  settle({...final,revision:5}); await vi.waitFor(()=>expect(manager.running).toBe(false)); attached();
});
