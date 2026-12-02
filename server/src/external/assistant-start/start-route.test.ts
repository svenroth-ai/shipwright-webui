/*
 * start-route.test.ts — POST /api/external/tasks/:id/start-in-terminal
 * (assistant-sessions WU 4A1). Every collaborator is a fake except the auth
 * chain (the real org write guard and operator-route guard) and the launch
 * spec check (real, on a throwaway leads folder). No process is started: the
 * pty manager is a recorder.
 */
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LeadwrightCliOutcome } from "../../core/leadwright-cli-client.js";
import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import type { LeadwrightStateResult } from "../../core/leadwright-state-reader.js";
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { orgWriteGuard } from "../../routes/org-write-guard.js";
import { ASSISTANT, SESSION_UUID, TASK_ID, makeLeadsFixture, specReply, type LeadsFixture } from "./assistant-start.test-fixtures.js";
import { createStartAuth } from "./start-auth.js";
import { createStartRouter } from "./start-route.js";

const TOKEN = "T".repeat(43);
const URL = `/api/external/tasks/${TASK_ID}/start-in-terminal`;
const BROWSER = { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: "http://localhost:5173", "user-agent": "test" };

let fx: LeadsFixture;
beforeEach(() => {
  fx = makeLeadsFixture();
});
afterEach(() => fx.cleanup());

function harness(over: { task?: Partial<ExternalTask>; state?: LeadwrightStateResult; reply?: LeadwrightCliOutcome; trusted?: boolean; transcript?: boolean; claimAfter?: string; ptyLive?: boolean | string; policyEnv?: Record<string, string> } = {}) {
  let row: ExternalTask = { taskId: TASK_ID, sessionUuid: SESSION_UUID, title: "Weekly plan", state: "draft", claimedBy: ASSISTANT, ...over.task } as ExternalTask;
  let refreshes = 0;
  const store = {
    get: (id: string) => (id === TASK_ID ? row : undefined),
    refreshRowFromDisk: vi.fn(async () => {
      refreshes++;
      if (refreshes > 1 && over.claimAfter !== undefined) row = { ...row, claimedBy: over.claimAfter };
      return row;
    }),
    patch: vi.fn((_id: string, p: Partial<ExternalTask>) => (row = { ...row, ...p })),
    persist: vi.fn(async () => {}),
  };
  const spawn = vi.fn();
  const ptyManager = { get: () => (over.ptyLive ? ({ shell: typeof over.ptyLive === "string" ? over.ptyLive : fx.claudeExe } as never) : undefined), spawn };
  const cfg = path.join(fx.leadsRoot, "daemon-config.json");
  const configDeps = { existsSync: (p: string) => path.resolve(p) === path.resolve(cfg), readFileSync: () => JSON.stringify({ leadsRoot: fx.leadsRoot, sdkSessionsPath: fx.sdkSessionsPath }) };
  const runCli = vi.fn(async () => over.reply ?? ({ kind: "ok", reply: specReply(fx) } as LeadwrightCliOutcome));
  const checkContract = vi.fn(async () => ({ kind: "ok", reply: { contractVersion: 1, ok: true } }) as LeadwrightCliOutcome);
  const verifyToken = vi.fn((presented: string): DaemonTokenCheck => (presented === TOKEN ? { ok: true } : { ok: false, reason: "token_mismatch", message: "no" }));
  const policy = resolveTrustedOrigins(over.policyEnv ?? {}, vi.fn(() => "100.64.0.1\n"));
  const auth = createStartAuth({ verifyToken, browserGuards: [orgWriteGuard, createOperatorRouteGuard({ policy, audit: () => {} })] });
  const app = createStartRouter({
    store,
    ptyManager: ptyManager as never,
    auth,
    leadsRoot: fx.leadsRoot,
    leadwrightCheckoutRoot: fx.lwRoot,
    webuiCheckout: fx.webuiRoot,
    sdkSessionsPath: fx.sdkSessionsPath,
    readState: () => over.state ?? { ok: true, state: { schemaVersion: 1, assistants: { [ASSISTANT]: {} as never } } },
    claudeExecutable: () => ({ ok: true, file: fx.claudeExe }),
    jsonlExistsOnDisk: async () => over.transcript ?? false,
    runCli: runCli as never,
    cliOptions: { configDeps },
    checkContract: checkContract as never,
    folderTrust: () => (over.trusted === false ? { trusted: false, reason: "untrusted" } : { trusted: true, by: fx.leadsRoot }),
    now: () => new Date("2026-12-01T10:00:00Z"),
  });
  const post = (headers: Record<string, string>, body?: string) => app.request(URL, { method: "POST", headers, body });
  return { post, spawn, store, runCli, verifyToken, row: () => row };
}

describe("start route: who may call", () => {
  // @covers FR-01.71
  it("Leadwright's daemon with its token starts the task and gets no secret back", async () => {
    const h = harness();
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ started: true, taskId: TASK_ID, assistant: ASSISTANT, kind: "task", caller: "daemon", stateSaved: true });
    expect(JSON.stringify(body)).not.toMatch(/LEADWRIGHT_|SECRET|TOKEN|settings/i);
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.71
  it("a wrong daemon token is refused and never falls back to the browser path", async () => {
    const h = harness();
    const res = await h.post({ "x-leadwright-daemon-token": "x".repeat(43), ...BROWSER });
    expect(res.status).toBe(403);
    expect(h.runCli).not.toHaveBeenCalled();
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("the operator's own page passes both browser guards", async () => {
    const h = harness();
    const res = await h.post(BROWSER);
    expect(res.status).toBe(200);
    expect((await res.json()).caller).toBe("operator");
  });

  // @covers FR-01.71
  it.each([
    ["a cross-site page", { ...BROWSER, "sec-fetch-site": "cross-site" }, 403],
    ["a request with no Sec-Fetch-Site and no Origin", { "content-type": "application/json" }, 403],
    ["a request with no Sec-Fetch-Site and an untrusted Origin", { "content-type": "application/json", origin: "http://evil.example" }, 403],
    ["a same-site request", { ...BROWSER, "sec-fetch-site": "same-site" }, 403],
    ["an untrusted Origin", { ...BROWSER, origin: "http://evil.example" }, 403],
    ["a form-encoded POST", { ...BROWSER, "content-type": "text/plain" }, 415],
  ])("refuses %s before Leadwright is asked", async (_n, headers, status) => {
    const h = harness();
    const res = await h.post(headers);
    expect(res.status).toBe(status);
    expect(h.runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.71
  it("operator decision 2026-12-01: a phone on plain-http Tailscale sends no Sec-Fetch-Site, only a trusted Origin, and is accepted", async () => {
    const h = harness({ policyEnv: { SHIPWRIGHT_NETWORK_PROFILE: "tailscale" } });
    const res = await h.post({ "content-type": "application/json", origin: "http://100.64.0.1:5173", host: "100.64.0.1:5173" });
    expect(res.status).not.toBe(403);
  });
});

describe("start route: refusals before anything starts", () => {
  const daemon = { "x-leadwright-daemon-token": TOKEN };

  // @covers FR-01.10
  it.each([
    ["Leadwright is not set up (no leadwright.json)", { state: { ok: false, reason: "absent" } as LeadwrightStateResult }, 404, "leadwright_not_set_up"],
    ["Leadwright's state file is broken", { state: { ok: false, reason: "invalid", detail: "x" } as LeadwrightStateResult }, 503, "leadwright_state_unusable"],
    ["the task is not claimed", { task: { claimedBy: undefined } }, 409, "task_not_claimed"],
    ["the task is done", { task: { state: "done" } }, 409, "launch_invalid_state"],
    ["a lead, not an assistant, claimed it", { task: { claimedBy: "cto-lead" } }, 409, "claimed_by_non_assistant"],
    ["the task already has a terminal", { ptyLive: true }, 409, "terminal_already_running"],
    ["a shell from before the claim is open", { ptyLive: "pwsh.exe" }, 409, "shell_terminal_open"],
    ["the task already has a session", { transcript: true }, 409, "session_already_exists"],
    ["the working folder is not trusted", { trusted: false }, 409, "folder_untrusted"],
  ])("%s", async (_n, over, status, error) => {
    const h = harness(over as never);
    const res = await h.post(daemon);
    expect(res.status).toBe(status);
    expect((await res.json()).error).toBe(error);
    expect(h.runCli).not.toHaveBeenCalled();
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("Leadwright's refusal is passed on and nothing starts", async () => {
    const h = harness({ reply: { kind: "refused", exit: "invalidState", reply: { contractVersion: 1, ok: false, error: { message: "inside a session" } } } as LeadwrightCliOutcome });
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("invalid_state");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("a config that does not match the WebUI's leads folder is refused", async () => {
    const h = harness({ reply: { kind: "config_mismatch", code: "leads_root_differs", reason: "x" } });
    expect((await h.post(daemon)).status).toBe(409);
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("a launch answer outside the perimeter is refused", async () => {
    const h = harness({ reply: { kind: "ok", reply: specReply(fx, { permissionMode: "bypassPermissions" }) } as LeadwrightCliOutcome });
    const res = await h.post(daemon);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("launch_spec_refused");
    expect(h.spawn).not.toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("a session pointed at another Leadwright CLI or daemon config is refused", async () => {
    for (const env of [{ LEADWRIGHT_CLI: path.join(fx.root, "evil", "leadwright.mjs") }, { LEADWRIGHT_CONFIG: path.join(fx.root, "other", "daemon-config.json") }]) {
      const reply = specReply(fx);
      const h = harness({ reply: { kind: "ok", reply: { ...reply, env: { ...(reply.env as object), ...env } } } as LeadwrightCliOutcome });
      const res = await h.post(daemon);
      expect(await res.json()).toEqual({ error: "launch_spec_refused" });
      expect(h.spawn).not.toHaveBeenCalled();
    }
  });

  // @covers FR-01.10
  it("a claim that moved while Leadwright answered stops the start", async () => {
    const h = harness({ claimAfter: "writer" });
    const res = await h.post(daemon);
    expect((await res.json()).error).toBe("claim_changed");
    expect(h.spawn).not.toHaveBeenCalled();
  });
});

describe("start route: the start", () => {
  // @covers FR-01.10
  it("runs Claude Code itself in the assistant's working folder with the checked argv and env, then marks the task started", async () => {
    const h = harness();
    await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(h.runCli).toHaveBeenCalledWith(fx.lwRoot, ["task-launch-spec", TASK_ID, "--webui-checkout", fx.webuiRoot], expect.objectContaining({ leadsRoot: fx.leadsRoot, sdkSessionsPath: fx.sdkSessionsPath }));
    const [taskId, opts] = h.spawn.mock.calls[0];
    expect(taskId).toBe(TASK_ID);
    expect(opts.claude.program).toBe(fx.claudeExe);
    expect(opts.shell).toBeUndefined();
    expect(opts.cwd).toBe(fx.workDir);
    expect(opts.claude.args).toContain("--tools");
    expect(opts.claude.args).toContain("/content:content-plan Plan the week - three posts");
    expect(opts.env.LEADWRIGHT_ASSISTANT).toBe(ASSISTANT);
    expect(opts.env.SHIPWRIGHT_LEADS_ROUTE_SECRET).toBeUndefined();
    expect(h.row()).toMatchObject({ state: "awaiting_external_start", launchedAt: "2026-12-01T10:00:00.000Z" });
    expect(h.store.persist).toHaveBeenCalled();
  });

  // @covers FR-01.10
  it("ignores a request body that names another settings file, kind or tool list", async () => {
    const h = harness();
    const body = JSON.stringify({ settingsPath: "C:/evil.json", kind: "skill-check", tools: ["Bash"], permissionMode: "bypassPermissions" });
    const res = await h.post(BROWSER, body);
    expect((await res.json()).kind).toBe("task");
    const argv: string[] = h.spawn.mock.calls[0][1].claude.args;
    expect(argv[argv.indexOf("--settings") + 1]).toBe(fx.settingsPath);
    expect(argv[argv.indexOf("--tools") + 1]).toContain("AskUserQuestion");
    expect(argv).not.toContain("bypassPermissions");
  });

  // @covers FR-01.10
  it("a failed save after the start keeps the session and says the state was not saved", async () => {
    const h = harness();
    h.store.persist.mockRejectedValueOnce(new Error("disk full"));
    const res = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ started: true, stateSaved: false });
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.10
  it("a second start while the first is running is refused", async () => {
    const h = harness();
    let release!: () => void;
    h.runCli.mockImplementationOnce(() => new Promise((r) => (release = () => r({ kind: "ok", reply: specReply(fx) } as never))) as never);
    const first = h.post({ "x-leadwright-daemon-token": TOKEN });
    await vi.waitFor(() => expect(h.runCli).toHaveBeenCalled());
    const second = await h.post({ "x-leadwright-daemon-token": TOKEN });
    expect((await second.json()).error).toBe("start_in_progress");
    release();
    expect((await first).status).toBe(200);
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });
});
