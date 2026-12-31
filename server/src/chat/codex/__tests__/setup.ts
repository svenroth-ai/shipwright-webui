/*
 * setup.ts — a chat manager whose driver is the Codex one, on the fake app-server. Test-only.
 */
import { ChatManager } from "../../chat-manager.js";
import { harness, sendAs } from "../../chat-test-deps.js";
import { codexDriver } from "../codex-driver.js";
import { fakeAppServer, settle, type FakeOptions } from "./fake-app-server.js";

export const current = { driver: undefined as unknown as () => unknown };

export function setup(options: FakeOptions & { version?: string; threadId?: string } = {}) {
  const server = fakeAppServer(options);
  const h = harness(options.threadId ? { threadId: options.threadId } : {});
  h.deps.spawn = server.spawn;
  current.driver = () => codexDriver({ spawn: server.spawn, env: () => ({}), exe: () => ({ file: "codex", prefix: [] }), version: () => options.version ?? "codex-cli 0.171.0" });
  const mgr = new ChatManager(h.deps);
  const session = () => mgr.sessionOf("t1")!;
  const send = async (text: string) => { const r = await sendAs(mgr, "t1", { type: "send", text }); await settle(); return r; };
  /** A message out and its turn under way. */
  const running = async (text = "hello") => { await send(text); await server.notify("turn/started", { turn: server.turn({}) }); };
  return { server, h, mgr, session, send, running, frame: async (f: Parameters<typeof sendAs>[2]) => { const r = await sendAs(mgr, "t1", f); await settle(); return r; } };
}
