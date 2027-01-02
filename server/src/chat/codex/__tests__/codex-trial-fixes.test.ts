/*
 * codex-trial-fixes.test.ts — what the owner's Codex trial found (FR-01.86): Claude's folder trust, "Awaiting launch",
 * the Info panel and what an approval card names.
 */
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { ChatManager } from "../../chat-manager.js";
import { upgradeRefusal } from "../../chat-checks.js";
import { installChatRuntime } from "../../chat-registry.js";
import { harness, sendAs } from "../../chat-test-deps.js";
import { markTaskTurn } from "../../../external/launch/launch-mark.js";
import { createSessionInfoRouter } from "../../../external/session-info/routes.js";
import { codexSessionInfo } from "../codex-session-info.js";
import { fakeAppServer, settle } from "./fake-app-server.js";
import { current, setup } from "./setup.js";

const production = vi.hoisted(() => ({ on: false }));
vi.mock("../../chat-drivers.js", async (actual) => {
  const real = await actual<typeof import("../../chat-drivers.js")>();
  return { driverFor: (task: never, ports: never) => (production.on ? real.driverFor(task, ports) : current.driver()) };
});
vi.mock("../codex-cli.js", async (actual) => ({
  ...(await actual<typeof import("../codex-cli.js")>()),
  resolveCodex: () => ({ file: "codex", prefix: [] }),
  probeCodexVersion: () => "codex-cli 0.171.0",
}));

const COMMAND = "item/commandExecution/requestApproval";
const card = (t: ReturnType<typeof setup>) => t.session().items.findLast((i) => i.kind === "permission")! as never as { input: Record<string, string> };

describe("a folder Claude does not trust", () => {
  it("does not stop a Codex task: Codex decides trust for itself", async () => { // @covers FR-01.86
    production.on = true;
    try {
      const server = fakeAppServer();
      const h = harness({ runtime: "codex" });
      h.state.trusted = false;
      h.deps.spawn = server.spawn;
      const mgr = new ChatManager(h.deps);
      expect(upgradeRefusal(h.deps, "t1")).toBeNull();
      expect(await sendAs(mgr, "t1", { type: "send", text: "hi" })).toBeNull();
      await settle();
      expect(server.sent().map((l) => l.method)).toContain("turn/start");
    } finally {
      production.on = false;
    }
  });

  it.each([{}, { runtime: "codex" as const, codexIntegrationMode: "codextender" as const }])("still stops a task that runs claude: %o", (task) => { // @covers FR-01.86
    const h = harness(task);
    h.state.trusted = false;
    expect(upgradeRefusal(h.deps, "t1")?.code).toBe("folder_not_trusted");
  });
});

describe("a Codex chat that runs", () => {
  it("tells the task so at its start: no transcript file ever will", async () => { // @covers FR-01.86
    const t = setup();
    const marked: unknown[] = [];
    t.h.deps.markLaunched = async (id, o) => void marked.push([id, o]);
    const turns: boolean[] = [];
    t.h.deps.turnState = (_id, running) => void turns.push(running);
    await t.running();
    expect(marked).toEqual([["t1", { running: false }]]); // launched; no turn yet
    expect(turns.at(-1)).toBe(true);
  });

  it.each([
    ["awaiting_external_start", "active"], ["idle", "active"], ["launch_failed", "active"], ["jsonl_missing", "active"], ["done", "done"], ["draft", "draft"],
  ])("moves a task from %s to %s", async (from, to) => { // @covers FR-01.86
    const row = { taskId: "t1", state: from };
    const store = { get: () => row, patch: (_id: string, p: object) => void Object.assign(row, p), persist: async () => undefined };
    await markTaskTurn(store as never, "t1", true);
    expect(row.state).toBe(to);
  });
});

describe("the Info panel of a Codex chat", () => {
  const usage = (inputTokens: number) => ({ tokenUsage: { last: { inputTokens, outputTokens: 5, cachedInputTokens: 100, reasoningOutputTokens: 0, totalTokens: inputTokens + 5 }, total: { inputTokens: 9999, outputTokens: 5, cachedInputTokens: 0, reasoningOutputTokens: 0, totalTokens: 10004 } } });
  const change = (id: string, changes: object[], status = "completed") => ({ item: { type: "fileChange", id, status, changes } });

  it("shows the context of the last answer, the model and the files that were written", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.notify("item/completed", change("f1", [{ path: "a.ts", kind: { type: "add" }, diff: "" }, { path: "gone.ts", kind: { type: "add" }, diff: "" }]));
    await t.server.notify("item/completed", change("f2", [{ path: "gone.ts", kind: { type: "delete" }, diff: "" }, { path: "a.ts", kind: { type: "update", move_path: "b.ts" }, diff: "" }]));
    await t.server.notify("item/completed", change("f3", [{ path: "refused.ts", kind: { type: "add" }, diff: "" }], "declined"));
    await t.server.notify("thread/tokenUsage/updated", usage(1200));
    const info = codexSessionInfo({ cwd: t.h.cwd, sessionUuid: "s" }, t.session())!;
    expect(info.context).toMatchObject({ tokens: 1200, model: "x", compactedSince: false });
    expect(info.outputs.map((o) => o.path)).toEqual([path.resolve(t.h.cwd, "b.ts")]);
  });

  it("is what the session-info route answers; without a chat it is missing", async () => { // @covers FR-01.86
    const t = setup();
    const task = { taskId: "t1", runtime: "codex", cwd: t.h.cwd, sessionUuid: "s" };
    const app = createSessionInfoRouter({ store: { get: () => task } as never, watcher: { findByUuid: async () => null } as never });
    const read = async () => (await (await app.request("/api/external/tasks/t1/session-info")).json()) as { status: string; info?: { context: { tokens: number | null } } };
    try {
      expect((await read()).status).toBe("missing");
      await t.running();
      await t.server.notify("thread/tokenUsage/updated", usage(77));
      installChatRuntime({ isLive: () => true, endTask: () => undefined, sessionOf: () => t.session() });
      expect((await read()).info?.context.tokens).toBe(77);
    } finally {
      installChatRuntime(null);
    }
  });
});

describe("what a card names", () => {
  it("marks a file and a write root outside the project, and a command's folder outside it", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    const outside = path.resolve(t.h.cwd, "..", "elsewhere.txt");
    await t.server.notify("item/started", { item: t.server.item({ type: "fileChange", id: "f1", status: "inProgress", changes: [{ path: outside, kind: { type: "add" }, diff: "" }, { path: "in.txt", kind: { type: "add" }, diff: "" }] }) });
    await t.server.request("q1", "item/fileChange/requestApproval", { itemId: "f1" });
    expect(card(t).input.file_path).toBe(`create ${outside} (outside the project)\ncreate in.txt`);
    await t.server.request("q2", COMMAND, { itemId: "c1", command: "ls", cwd: path.dirname(t.h.cwd) });
    expect(card(t).input.description).toBe(`In: ${path.dirname(t.h.cwd)} (outside the project)`);
  });

  it("says by the kind of the request what for this session grants", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    const scope = () => (t.session().items.findLast((i) => i.kind === "permission") as never as { suggestions: { scope: string }[] }).suggestions[0].scope;
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "ls" });
    expect(scope()).toBe("command");
    await t.server.request("q2", COMMAND, { itemId: "c2", command: "curl h", networkApprovalContext: { host: "h", protocol: "https" } });
    expect(scope()).toBe("host");
    await t.server.notify("item/started", { item: t.server.item({ type: "fileChange", id: "f1", status: "inProgress", changes: [{ path: "in.txt", kind: { type: "add" }, diff: "" }] }) });
    await t.server.request("q3", "item/fileChange/requestApproval", { itemId: "f1" });
    expect(scope()).toBe("files");
    await t.server.request("q4", "item/fileChange/requestApproval", { itemId: "f1", grantRoot: t.h.cwd });
    expect(scope()).toBe("folder");
  });

  it("says where a command goes when Codex only proposes to let the host through", async () => { // @covers FR-01.86
    const t = setup();
    await t.running();
    await t.server.request("q1", COMMAND, { itemId: "c1", command: "curl https://example.com", proposedNetworkPolicyAmendments: [{ host: "example.com", action: "allow" }, { host: "blocked.test", action: "deny" }] });
    expect(card(t).input.description).toBe("Goes to the network: example.com");
    expect(t.server.problems).toEqual([]);
  });
});
