/*
 * What the tests of the waiting send share. Each test file mocks `useChatSocket` to read `sock.current`.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { vi } from "vitest";

import type { ChatClientFrame, ChatItem, ChatMeta } from "../../types/chatWire";
import { INITIAL_CHAT_STATE, type ChatState } from "./chatReducer";
import { ChatPane } from "./ChatPane";
import type { ChatSocket } from "./useChatSocket";

export const sock: { current: ChatSocket; accepts: boolean } = { current: undefined as unknown as ChatSocket, accepts: true };
export const meta = (status: ChatMeta["status"] = "idle", over: Partial<ChatMeta> = {}): ChatMeta => ({ taskId: "t1", status, model: null, mode: null, sessionId: null, unknownLines: 0, ...over });
export const state = (items: ChatItem[] = [], m: ChatMeta = meta(), over: Partial<ChatState> = {}): ChatState => ({ ...INITIAL_CHAT_STATE, ready: true, meta: m, items, ...over });
export const sent: ChatClientFrame[] = [];
export const setSock = (s: Partial<ChatSocket> & { state: ChatState }) => {
  sock.current = { connection: "open", refusal: null, send: (f) => { if (!sock.accepts) return false; sent.push(f); return true; }, retry: vi.fn(), ...s };
};
export const up = (items: ChatItem[] = [], m: ChatMeta = meta(), over: Partial<ChatState> = {}) => setSock({ state: state(items, m, over) });
export const down = () => setSock({ connection: "disconnected", state: state([], meta(), { ready: false }) });
const props = { taskId: "t1", taskState: "draft", active: true, onUnsupported: vi.fn() };
export let rerenderPane: (p?: Partial<typeof props>) => void;
export const view = (strict = false) => {
  const el = (p: Partial<typeof props> = {}) => (strict ? <StrictMode><ChatPane {...props} {...p} /></StrictMode> : <ChatPane {...props} {...p} />);
  const r = render(el());
  rerenderPane = (p) => r.rerender(el(p));
  return r;
};
export const input = () => screen.getByTestId("chat-input") as HTMLTextAreaElement;
export const type = (text: string) => fireEvent.change(input(), { target: { value: text } });
export const press = () => fireEvent.click(screen.getByTestId("chat-send"));
export const sends = () => sent.filter((f): f is Extract<ChatClientFrame, { type: "send" }> => f.type === "send");
export const note = () => screen.queryByTestId("chat-waiting");
export const user = (clientId: string, text = "hello"): ChatItem => ({ kind: "user", id: "u1", text, ts: 0, clientId });

/** A page that is reconnecting, with a message typed and Send pressed. */
export function armed(text = "hello", strict = false) {
  down();
  view(strict);
  type(text);
  press();
}

export function resetPane() {
  sent.length = 0;
  sock.accepts = true;
}
