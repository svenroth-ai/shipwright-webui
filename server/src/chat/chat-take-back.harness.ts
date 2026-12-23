/*
 * chat-take-back.harness.ts — what the tests of taking a waiting message back share (FR-01.86): the real frame handler,
 * session and reducer; the CLI lines are invented in the shapes probed on 2.1.357. Test-only helper.
 */
import { initLine, TASK_UUID } from "./chat-fake-child.js";
import { handleClientFrame, type FrameContext } from "./chat-frames.js";
import { parseCliLine } from "./chat-protocol.js";
import { ChatSession } from "./chat-session.js";
import type { ChatClientFrame, ChatItem, ChatServerFrame } from "./chat-types.js";

type Reply = Extract<ChatServerFrame, { type: "take_back" }>;
type User = Extract<ChatItem, { kind: "user" }>;
export const life = (uuid: string, state: string) => ({ type: "command_lifecycle", command_uuid: uuid, state });
export const replayOf = (uuid: string, text: string) => ({ type: "user", message: { role: "user", content: text }, uuid, isReplay: true });

export function setup(over: Partial<FrameContext> = {}) {
  const s = new ChatSession("t1");
  s.boundSessionId = TASK_UUID;
  const written: Record<string, unknown>[] = [];
  const replies: Reply[] = [];
  const ctx: FrameContext = {
    session: s, ensureProcess: async () => undefined, write: (l) => { written.push(JSON.parse(l) as Record<string, unknown>); },
    reply: (f) => replies.push(f), imageOk: () => true, hasProcess: () => true, end: () => undefined, ...over,
  };
  const feed = (...lines: unknown[]) => { for (const l of lines) s.feed(parseCliLine(JSON.stringify(l))); };
  const act = (frame: ChatClientFrame) => handleClientFrame(ctx, frame);
  const users = () => s.items.filter((i): i is User => i.kind === "user");
  /** A message sent behind a running turn: its item and the uuid written with it. */
  const queue = async (text: string, extra: { images?: string[]; clientId?: string } = {}) => {
    if (!s.isRunning) feed(initLine());
    await act({ type: "send", text, ...extra });
    const uuid = written.at(-1)!.uuid as string;
    feed(life(uuid, "queued"));
    return { id: users().at(-1)!.id, uuid };
  };
  const lastRequest = () => written.filter((w) => w.type === "control_request").at(-1) as { request_id: string; request: { subtype: string; message_uuid: string } } | undefined;
  const answer = (response: Record<string, unknown>, subtype = "success", requestId = lastRequest()!.request_id) =>
    feed({ type: "control_response", response: subtype === "success" ? { subtype, request_id: requestId, response } : { subtype, request_id: requestId, ...response } });
  return { s, ctx, written, replies, feed, act, users, queue, lastRequest, answer };
}
