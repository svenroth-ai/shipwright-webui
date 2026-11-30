/*
 * spike-ws-attach.ts — campaign assistant-sessions, unit S, question 1.
 *
 * SPIKE PROBE, NOT SHIPPED. A plain `ws` client (not a browser) attaches to
 * `/api/terminal/:taskId/ws` of a running spike-server-pty.ts, prints every
 * control envelope it receives (ready / second-attach / writer-promoted …),
 * counts data bytes, optionally sends one data frame, and closes after N ms.
 * It deliberately does NOT do what the browser's useAutoLaunch does (type a
 * launch command on `ready`): the question is what the SERVER does on attach.
 *
 * Usage (from server/):
 *   SPIKE_TOKEN=<token printed by spike-server-pty> node node_modules/tsx/dist/cli.mjs ../scripts/spike-ws-attach.ts <port> <taskId> <ms> [origin] [sendData]
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(path.join(here, "..", "server", "package.json"));
const WebSocket = req("ws");

const [port, taskId, msArg, originArg, sendData] = process.argv.slice(2);
if (!port || !taskId) { console.error("usage: <port> <taskId> [ms] [origin|none|-] [sendData]"); process.exit(2); }
const origin = originArg && originArg !== "-" ? originArg : `http://localhost:${port}`;
const url = `ws://127.0.0.1:${port}/api/terminal/${taskId}/ws`;
const token = process.env.SPIKE_TOKEN ?? "";
const headers: Record<string, string> = { "x-spike-token": token };
if (originArg !== "none") headers.Origin = origin;
const ws = new WebSocket(url, { headers });
let dataBytes = 0;
let dataFrames = 0;
ws.on("open", () => {
  console.log(`open ${url} origin=${originArg === "none" ? "(none)" : origin}`);
  if (sendData) setTimeout(() => ws.send(JSON.stringify({ type: "data", payload: JSON.parse(`"${sendData}"`) })), 500);
});
ws.on("message", (raw: Buffer) => {
  const m = JSON.parse(raw.toString("utf-8"));
  if (m.type === "data") { dataBytes += m.payload.length; dataFrames++; return; }
  if (m.type === "replay_snapshot") { console.log(`envelope replay_snapshot bytes=${JSON.stringify(m).length}`); return; }
  console.log(`envelope ${JSON.stringify(m)}`);
});
ws.on("unexpected-response", (_req: unknown, res: { statusCode: number }) => console.log(`upgrade refused: HTTP ${res.statusCode}`));
ws.on("error", (e: Error) => console.log(`error ${e.message}`));
ws.on("close", (code: number) => { console.log(`close code=${code} dataFrames=${dataFrames} dataBytes=${dataBytes}`); process.exit(0); });
setTimeout(() => ws.close(), Number(msArg ?? 3000));
