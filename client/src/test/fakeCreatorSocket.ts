import { vi } from "vitest";
import { FakeWebSocket } from "./fakeTerminalSocket";
import type { ChatClientFrame, ChatItem, ChatMeta, ChatServerFrame } from "../types/chatWire";

/** A synthetic socket using the real ChatPane wire types and user receipt. */
export function mockCreatorSocket(onSend: (frame: Extract<ChatClientFrame, { type: "send" }>) => void, initial?: () => ChatItem[], deferReceipt = false) {
  let current: ChatItem[] = [];
  const meta = (status: ChatMeta["status"]): ChatMeta => ({ taskId: "creator-test", status, model: null, mode: null, sessionId: null, unknownLines: 0 });
  class Socket extends FakeWebSocket {
    private seq = 0;
    constructor(url:string) {
      super(url);
      queueMicrotask(() => {
        if (!current.length && initial) current = initial();
        this.__message(JSON.stringify({ type: "snapshot", seq: this.seq, meta: meta("idle"), items: current }));
      });
    }
    frame(frame: ChatServerFrame) { this.__message(JSON.stringify(frame)); }
    override send(raw:string) {
      super.send(raw);
      const frame = JSON.parse(raw) as ChatClientFrame;
      if (frame.type !== "send") return;
      const item: ChatItem = { kind: "user", id: `user-${++this.seq}`, text: frame.text, ts: Date.now(), clientId: frame.clientId };
      current = [...current, item];
      if (!deferReceipt) this.frame({ type: "item_added", seq:this.seq, item });
      this.frame({ type: "status", seq:++this.seq, meta: meta("running") });
      onSend(frame);
      if (!deferReceipt) setTimeout(() => { if (this.readyState === FakeWebSocket.OPEN) this.frame({ type: "status", seq:++this.seq, meta: meta("idle") }); }, 20);
    }
  }
  FakeWebSocket.reset();
  vi.stubGlobal("WebSocket", Socket);
}
