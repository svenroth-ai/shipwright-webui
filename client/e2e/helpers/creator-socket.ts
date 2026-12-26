import type { Page, WebSocketRoute } from "@playwright/test";

/** The real ChatPane receives server wire frames; the simulated provider never leaves the test browser. */
export async function creatorSocket(page: Page, read: () => { role: string; text: string }[], turn: (message: string) => Promise<void> | void = () => undefined, isResearch?: (message: string) => boolean) {
  const sockets = new Set<WebSocketRoute>();
  let seq = 0, running = false;
  let active: { text: string; clientId?: string } | undefined;
  let lastClientId: string | undefined;
  let stopped = false;
  const sent: unknown[] = [];
  const meta = () => ({ taskId: "creator-test", status: running ? "running" : "idle", model: null, mode: null, sessionId: null, unknownLines: 0, creatorRevision: Math.floor(read().length / 2), ...(running ? { activity: "Researching public sources" } : {}) });
  function items() {
    const history = read();
    return [...history.map((message, i) => message.role === "user" ? { kind: "user", id: `u-${i}`, text: message.text, ts: Date.now(), ...(i === history.length - 2 && lastClientId ? { clientId: lastClientId } : {}) } : { kind: "assistant_text", id: `a-${i}`, text: message.text, done: true }),
      ...(active ? [{ kind: "user", id: "active-user", text: active.text, ts: Date.now(), clientId: active.clientId }] : [])];
  }
  const broadcast = () => { for (const socket of sockets) socket.send(JSON.stringify({ type: "snapshot", seq: ++seq, meta: meta(), items: items() })); };
  async function start(message: string, clientId?: string, research = false) {
    if (running) return;
    active = { text: message, clientId }; running = true; broadcast();
    if (research) for (const socket of sockets) socket.send(JSON.stringify({ type: "item_added", seq: ++seq, item: { kind: "tool", id: "search-tool", name: "WebSearch", input: {}, status: "running" } }));
    await turn(message);
    lastClientId = active.clientId; active = undefined; running = false; broadcast();
  }
  await page.route("**/api/org/skill-creator/chat", route => route.fulfill({ json: { id: "creator-test" } }));
  await page.routeWebSocket("**/api/org/skill-creator/chat/*/ws", socket => {
    sockets.add(socket);
    socket.send(JSON.stringify({ type: "snapshot", seq: ++seq, meta: meta(), items: items() }));
    socket.onClose(() => sockets.delete(socket));
    socket.onMessage(async data => {
      const frame = JSON.parse(String(data));
      if (frame.type === "ping") { socket.send(JSON.stringify({ type: "pong" })); return; }
      if (frame.type === "stop") { stopped = true; return; }
      if (frame.type !== "send" || running) return;
      sent.push(frame);
      await start(frame.text, frame.clientId, isResearch?.(frame.text));
    });
  });
  return { start, sent, disconnect: () => { for (const socket of sockets) socket.close({ code: 1012, reason: "Synthetic reconnect" }); }, get stopped() { return stopped; } };
}
