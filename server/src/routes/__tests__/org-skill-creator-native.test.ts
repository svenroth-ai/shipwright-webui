import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import WebSocket from "ws";
import { registerSkillCreatorRoute } from "../org-skill-creator.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { installChatRuntime } from "../../chat/chat-registry.js";
import { createChatGuard, createChatOriginVerdict } from "../../chat/chat-guard.js";
import { createChatRoutes } from "../../chat/routes.js";
import { ChatManager } from "../../chat/chat-manager.js";
import { harness } from "../../chat/chat-test-deps.js";
import { initLine, resultLine } from "../../chat/chat-fake-child.js";
import { CreatorWorkspaceTasks, installCreatorChatRuntime } from "../../chat/creator-workspace.js";
import type { runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import type { ChatServerFrame } from "../../chat/chat-types.js";

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
  installCreatorChatRuntime(undefined);
  installChatRuntime(null);
});
const source = { assistantId: "planner", learnings: [{ line: 1, hash: "a".repeat(16) }, { line: 2, hash: "b".repeat(16) }] };
const empty = { revision: 0, messages: [], ready: false, costUsd: null };

// @covers FR-01.84
it.each([{}, { base: "example" }, { source }, { base: "example", source }])(
  "uses the real shared chat manager for a scoped authoring workspace (%j)", async selection => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "creator-native-test-")));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    const workspace = { id: "01234567-2222-4333-8444-555555555555", directory: path.join(root, ".skill-creator", "workspaces", "01234567-2222-4333-8444-555555555555"), draft: "draft.json" as const };
    mkdirSync(workspace.directory, { recursive: true });
    const tasks = new CreatorWorkspaceTasks(root);
    const fake = harness();
    cleanup.push(() => rmSync(fake.cwd, { recursive: true, force: true }));
    const deps = { ...fake.deps, getTask: (id: string) => tasks.get(id), isCreatorTask: (id: string) => !!tasks.get(id) };
    fake.state.taskView = "terminal"; // explicit creator flow still uses normal chat engine
    const manager = new ChatManager(deps);
    cleanup.push(() => manager.killAll());
    const policy = resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: "http://fixture.ts.net:3847" });
    installCreatorChatRuntime({ manager, tasks, deps });
    installChatRuntime({ isLive: id => manager.isLive(id), endTask: (id, reason) => manager.endTask(id, reason),
      originAllows: createChatOriginVerdict({ policy, audit: () => undefined }) });
    let draft: { revision: number; ready: boolean; [key: string]: unknown } = empty;
    let finishReview!: () => void;
    const reviewGate = new Promise<void>(resolve => { finishReview = resolve; });
    const run = vi.fn<typeof runLeadwrightOperatorCli>().mockImplementation(async (_root, _args, options) => {
      const request = options?.input?.creator as { action: string };
      if (request.action === "workspace") {
        expect(options?.requiredCreatorWorkspaceVersion).toBe(1);
        draft = { ...empty, ...selection, workspace, revision: 1 };
      }
      if (request.action === "import" && draft.ready) {
        options?.onStderrLine?.('LW_CREATOR {"type":"system","subtype":"status","status":"reused"}');
        return { kind: "ok", reply: { ok: true, command: "skill creator", contractVersion: 2, creator: {...draft,creatorPrepareVersion:1} } };
      }
      if (request.action === "import") {
        options?.onStderrLine?.('LW_CREATOR {"type":"system","subtype":"status","status":"auditing"}');
        options?.onStderrLine?.('LW_CREATOR {"type":"system","subtype":"status","status":"private data"}');
        await reviewGate;
        draft = { ...draft, revision: 2, ready: true, audit: "Reviewed", plan: { name: "new-skill", intent: "Review reports",
          capabilities: ["Compare"], scenarios: ["A review"], boundaries: [], instructions: "Read" },
          ...("source" in selection ? { coverage: [{ lines: [1, 2], capability: 1, treatment: "Read", unresolved: false }] } : {}),
          research: { sources: [{ title: "W3C", url: "https://www.w3.org/WAI/WCAG22/#contrast-minimum", finding: "Check contrast" }] } };
      }
      if (request.action === "invalidate") {
        expect(draft.ready).toBe(true);
        draft = { ...draft, revision: 3, ready: false };
      }
      if (request.action === "discard") draft = { ...empty, revision: 4 };
      return { kind: "ok", reply: { ok: true, command: "skill creator", contractVersion: 2, creator: draft } };
    });
    const app = new Hono();
    const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app });
    createChatRoutes({ manager, deps: fake.deps, guard: createChatGuard({policy, audit: () => undefined, taskView: async () => "chat"}),
      upgradeWebSocket: upgradeWebSocket as never, centralRootFor: () => null })(app);
    createChatRoutes({ manager, deps, guard: createChatGuard({policy, audit: () => undefined, taskView: async () => "chat",creatorContent:true}),
      upgradeWebSocket: upgradeWebSocket as never, centralRootFor: () => null, creatorContentOnly:true })(app);
    registerSkillCreatorRoute(app, { leadsRoot: root, honoHost: "127.0.0.1", leadwrightCheckoutRoot: undefined,
      operatorGuard: createOperatorRouteGuard({ policy, audit: () => undefined }), runOperatorCli: run }, upgradeWebSocket as never);
    const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
    injectWebSocket(server);
    if (!server.listening) await new Promise<void>(resolve => server.once("listening", resolve));
    cleanup.push(() => server.close());
    const port = (server.address() as AddressInfo).port;
    const origin = "http://127.0.0.1:" + port;
    const headers = { origin: "http://fixture.ts.net:3847", "sec-fetch-site": "same-origin", "content-type": "application/json" };
    const post = (url: string, body: object, extra: Record<string, string> = {}) => fetch(origin + url, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body) });
    const endpoint = "/api/org/skill-creator/chat";
    expect((await post(endpoint, { revision: 0, ...selection }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    fake.state.trusted = false;
    expect((await post(endpoint, { revision: 0, ...selection })).status).toBe(403);
    expect(fake.children).toHaveLength(0);
    fake.state.trusted = true;
    if ("source" in selection) {
      const unavailable = { kind: "refused", exit: "failed", reply: { ok: false, command: "skill creator", contractVersion: 2,
        error: { code: "failed", reason: "creator-evidence-unavailable", message: "Private fixture path", applied: false } } } as const;
      run.mockResolvedValueOnce({kind:"ok",reply:{ok:true,command:"skill creator",contractVersion:2,creator:draft}});
      run.mockResolvedValueOnce(unavailable);
      const failedOpen = await post(endpoint, {revision:1,...selection});
      expect(failedOpen.status).toBe(502);
      const failure = await failedOpen.json();
      expect(failure).toMatchObject({error:"leadwright_failed",reason:"creator-evidence-unavailable"});
      expect(JSON.stringify(failure)).not.toContain("Private fixture path");
    }
    const opened = await post(endpoint, { revision: 1, ...selection });
    expect(opened.status).toBe(200);
    const { id } = await opened.json() as { id: string };
    expect(id).toBe("creator-" + workspace.id);
    expect((await fetch(origin + "/api/chat/" + id + "/remote", {headers})).status).toBe(404);
    expect((await post("/api/chat/" + id + "/older", {before:10,token:"x"})).status).toBe(404);
    expect((await post(endpoint + "/t1/older", {before:10,token:"x"})).status).toBe(404);
    const connect = async () => {
      const frames: ChatServerFrame[] = [];
      const socket = new WebSocket("ws://127.0.0.1:" + port + endpoint + "/" + id + "/ws", { headers });
      cleanup.push(() => socket.terminate());
      socket.on("message", raw => frames.push(JSON.parse(String(raw))));
      await vi.waitFor(() => expect(frames.some(frame => frame.type === "snapshot")).toBe(true));
      return { socket, frames };
    };
    const first = await connect();
    expect(fake.children).toHaveLength(0);
    const long = "A useful drafting goal. ".repeat(100) + "UNIQUE-TAIL";
    first.socket.send(JSON.stringify({ type: "send", clientId: "first", text: long }));
    await vi.waitFor(() => expect(fake.children).toHaveLength(1));
    const startingOpen = await post(endpoint, {revision:1,...selection});
    expect(startingOpen.status).toBe(200);
    expect(await startingOpen.json()).toMatchObject({id});
    expect(fake.children).toHaveLength(1);
    fake.children[0].line(initLine({ session_id: workspace.id }));
    await vi.waitFor(() => expect(JSON.stringify(fake.children[0].sent)).toContain("UNIQUE-TAIL"));
    expect(JSON.stringify(fake.children[0].sent)).toContain("/leadwright-skill-creator ");
    manager.settingSavedForRemote(true);
    expect(manager.remote.wishOf(id)).toBe(false);
    expect(await manager.canConnect(id)).toBe(false);
    expect(await manager.startForRemote(id)).toBe(false);
    fake.children[0].line({ type: "assistant", message: { id: "answer", content: [{ type: "text", text: "What should it do?" }] } });
    const user = fake.children[0].sent.find(frame => frame.type === "user")!;
    fake.children[0].line({ ...user, isReplay: true });
    fake.children[0].line(resultLine());
    await vi.waitFor(() => expect(manager.sessionOf(id)?.meta().status).toBe("idle"));
    const importing = post("/api/org/skill-creator", { action: "import", revision: 1, workspaceId: workspace.id });
    await vi.waitFor(() => expect(run.mock.calls.some(call => (call[2]?.input?.creator as {action:string}).action === "import")).toBe(true));
    const callsBeforeReviewAttach = run.mock.calls.length;
    const reviewingOpen = await post(endpoint, {revision:1,...selection});
    expect(reviewingOpen.status).toBe(200);
    expect(await reviewingOpen.json()).toMatchObject({id,draft:{reviewing:true,preparePhase:"auditing"}});
    expect((await post(endpoint, {revision:0,...selection})).status).toBe(429);
    expect(await (await post(endpoint + "/" + id + "/summary", {})).json()).toMatchObject({reviewing:true,preparePhase:"auditing"});
    expect(await (await post("/api/org/skill-creator", {action:"read"})).json()).toMatchObject({revision:1,reviewing:true,preparePhase:"auditing"});
    expect(run.mock.calls).toHaveLength(callsBeforeReviewAttach);
    finishReview();
    const imported = await importing;
    expect(imported.status).toBe(200);
    const finishedSummary = await (await post(endpoint + "/" + id + "/summary", {})).json();
    expect(finishedSummary).toMatchObject({reviewing:false});
    expect(finishedSummary.preparePhase).toBeUndefined();
    expect(await imported.json()).toMatchObject({ready:true,revision:2,research:{sources:[{url:"https://www.w3.org/WAI/WCAG22/#contrast-minimum"}]}});
    const reused = await post("/api/org/skill-creator", { action: "import", revision: 2, workspaceId: workspace.id });
    expect(reused.status).toBe(200);
    expect(await reused.json()).toMatchObject({ready:true,revision:2,creatorPrepareVersion:1});
    first.socket.terminate();
    const second = await connect();
    second.socket.send(JSON.stringify({ type: "send", clientId: "second", text: "Please refine it." }));
    await vi.waitFor(() => expect(JSON.stringify(fake.children[0].sent)).toContain("Please refine it."));
    expect(fake.children).toHaveLength(1);
    expect(run.mock.calls.filter(call => (call[2]?.input?.creator as {action:string}).action === "invalidate")).toHaveLength(1);
    expect(draft.ready).toBe(false);
    expect(run.mock.calls.filter(call => (call[2]?.input?.creator as {action: string}).action === "workspace").map(call => call[2]?.input?.creator)).toEqual([{ action: "workspace", revision: 0, ...selection }, ...("source" in selection ? [{ action: "workspace", revision: 1 }] : []), { action: "workspace", revision: 1 }, { action: "workspace", revision: 1 }]);
    expect(run.mock.calls.some(call => (call[2]?.input?.creator as {action: string}).action === "nativeTurn")).toBe(false);
    writeFileSync(path.join(workspace.directory, "summary.json"), JSON.stringify({ intent: "Review work", capabilities: ["Find gaps"], openQuestions: [] }));
    const summary = await fetch(origin + endpoint + "/" + id + "/summary", { method: "POST", headers: { origin: headers.origin, "content-type": "application/json" }, body: "{}" });
    expect(await summary.json()).toMatchObject({ summary: { intent: "Review work" } });
    expect((await fetch(origin + endpoint + "/" + id + "/summary", { method: "POST", headers: { origin: "http://other.ts.net:3847", "content-type": "application/json" }, body: "{}" })).status).toBe(403);
    expect((await post("/api/org/skill-creator", { action: "turn", revision: 1, message: "legacy" })).status).toBe(400);
    const sent = fake.children[0].sent.filter(frame => frame.type === "user").at(-1)!;
    fake.children[0].line({ ...sent, isReplay: true });
    fake.children[0].line(resultLine());
    await vi.waitFor(() => expect(manager.sessionOf(id)?.meta().status).toBe("idle"));
    expect((await post("/api/org/skill-creator", { action: "discard", revision: 3 })).status).toBe(200);
    expect(tasks.get(id)).toBeUndefined();
  });
