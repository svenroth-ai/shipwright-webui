import { afterEach, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import WebSocket from "ws";
import type { AddressInfo } from "node:net";
import { registerSkillCreatorRoute } from "../org-skill-creator.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import type { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import type { ChatServerFrame } from "../../chat/chat-types.js";

const cleanup: (() => void)[] = [];
afterEach(() => { while (cleanup.length) cleanup.pop()?.(); });
const source = { assistantId:"planner", learnings:[{line:1,hash:"a".repeat(16)},{line:2,hash:"b".repeat(16)}] };

// @covers FR-01.84
it.each([{}, { base:"example" }, { source }, { base:"example", source }])("opens a scoped native socket and validates its first paid reply (%j)", async selection => {
  const first = { revision:0, messages:[], ready:false, costUsd:null };
  const second = { revision:1, messages:[{role:"user",text:"Help me"},{role:"assistant",text:"What should it do?"}], ready:false, costUsd:0.05,
    ...selection, candidate:"2026 design (UI)", outcome:"clarifying", pendingAction:{kind:"research",topic:"2026 design (UI)",revision:1} };
  let saved = false;
  const run = vi.fn<typeof runLeadwrightOperatorCli>().mockImplementation(async (_root,_args,options) => {
    const q = options?.input?.creator as { action:string };
    if (q.action === "read") return { kind:"ok",reply:{ ok:true,command:"skill creator",contractVersion:2,creator:saved ? second : first } };
    expect(options?.requiredCreatorChatVersion).toBe(1);
    options?.onStderrLine?.('LW_CREATOR {"type":"system","subtype":"status","status":"drafting"}');
    saved = true;
    return { kind:"ok",reply:{ ok:true,command:"skill creator",contractVersion:2,creator:second } };
  });
  const app = new Hono();
  const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({app});
  registerSkillCreatorRoute(app, { leadsRoot:"/synthetic",honoHost:"127.0.0.1", leadwrightCheckoutRoot:undefined,
    operatorGuard:createOperatorRouteGuard({policy:resolveTrustedOrigins({}),audit:()=>undefined}),runOperatorCli:run },upgradeWebSocket as never);
  const server = serve({ fetch:app.fetch, port:0, hostname:"127.0.0.1" }); injectWebSocket(server);
  await new Promise<void>(resolve => server.once("listening", resolve));
  cleanup.push(() => server.close());
  const port = (server.address() as AddressInfo).port;
  const origin = `http://127.0.0.1:${port}`;
  const headers = {origin:"http://localhost:5173","sec-fetch-site":"same-origin","content-type":"application/json"};
  const post = (url:string, body:object, extra:Record<string,string>={}) => fetch(origin+url,{method:"POST",headers:{...headers,...extra},body:JSON.stringify(body)});
  const endpoint = "/api/org/skill-creator/chat";
  expect((await post(endpoint,{revision:0,...selection},{"sec-fetch-site":"cross-site"})).status).toBe(403);
  const open = await post(endpoint,{revision:0,...selection}); expect(open.status).toBe(200);
  const { id } = await open.json() as {id:string};
  const frames: ChatServerFrame[] = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}${endpoint}/${id}/ws`,{headers}); cleanup.push(()=>ws.terminate());
  ws.on("message", data=>frames.push(JSON.parse(String(data))));
  await vi.waitFor(()=>expect(frames.some(frame=>frame.type==="snapshot")).toBe(true));
  ws.send(JSON.stringify({type:"send",clientId:"c-one",text:"Help me",creator:{revision:0}}));
  await vi.waitFor(()=>expect(frames.some(frame=>frame.type==="snapshot" && frame.items.some(item=>item.kind==="assistant_text" && item.text==="What should it do?"))).toBe(true));
  expect(run.mock.calls[1]?.[2]?.input).toEqual({creator:{action:"nativeTurn",mode:"chat",revision:0,message:"Help me",...selection}});
  expect((await post(`${endpoint}/${id}/confirm`,{kind:"research",revision:0,candidate:"2026 design (UI)"})).status).toBe(409);
  expect((await post(`${endpoint}/${id}/confirm`,{kind:"research",revision:1,candidate:"Other topic"})).status).toBe(409);
  expect(run).toHaveBeenCalledTimes(2);
  const other = { ...selection, base: selection.base ? undefined : "different" };
  expect((await post(endpoint,{revision:1,...other})).status).toBe(409);
  expect((await post(endpoint,{revision:1,...other,resume:true})).status).toBe(200);
  if ("source" in selection) {
    const subset = { ...selection, source: { ...source, learnings: source.learnings.slice(1) } };
    expect((await post(endpoint,{revision:1,...subset})).status).toBe(409);
    expect((await post(endpoint,{revision:1,...subset,resume:true})).status).toBe(200);
  }
});
