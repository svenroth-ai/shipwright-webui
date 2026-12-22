import { serve } from "@hono/node-server";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { createOrgApiRouter } from "./org.js";
import { runLeadwrightCli, runLeadwrightOperatorCli } from "../core/leadwright-cli-client.js";
import { makeAssistant, writeAssistants } from "../test/leadwright-state-fixture.js";
import type { AssistantWizardRouteDeps } from "./org-assistant-wizard.js";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { createSetupAccess } from "../core/setup-access.js";
import { createOperatorRouteGuard } from "../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { ok, setup } from "./org-assistant-wizard.fixtures.js";

const base = "/api/org/assistants/onboarding";
const authority = "command.example-tailnet.ts.net";
const origin = "https://" + authority;
const otherAuthority = "another.example-tailnet.ts.net";
const localOrigin = "http://localhost:3847";
const localBrowser = { host: "localhost:3847", "sec-fetch-site": "same-origin", "x-shipwright-client": "wizard" };
const owner = "operator@example.test";
const viaServe = {
  host: authority,
  "x-forwarded-host": authority,
  "x-forwarded-proto": "https",
  "x-forwarded-for": "100.64.0.42",
  "tailscale-user-login": owner,
  "x-shipwright-client": "wizard",
  "sec-fetch-site": "same-origin",
};
const localOnly = { projectIds: [], skillRoots: [], syncRoots: [], localOnly: true };
const extension = { projectIds: [], projectFolders: ["C:/Synthetic/Project"], skillRoots: ["C:/Synthetic/Skills"] };

async function fixture(over: Partial<AssistantWizardRouteDeps> = {}) {
  const policy = resolveTrustedOrigins({ WEBUI_TRUSTED_ORIGINS: [origin, localOrigin, "https://" + otherAuthority].join(",") });
  const node = { BackendState: "Running", Self: { DNSName: authority + ".", UserID: 42, Tags: [] as string[] },
    User: { 42: { LoginName: owner } } };
  let funnel = false;
  let mapped = true;
  const load = vi.fn(async (args: string[]) => JSON.stringify(args[0] === "status" ? node : {
    TCP: { 443: { HTTPS: true } },
    Web: { [authority + ":443"]: { Handlers: { "/": { Proxy: mapped ? "http://127.0.0.1:3847" : "http://127.0.0.1:3848" } } } },
    AllowFunnel: { [authority + ":443"]: funnel },
  }));
  const access = createSetupAccess({ host: "127.0.0.1", port: 3847, originAllowed: policy.isAllowed }, load);
  const app = setup({ setupPort: 3847, setupAccess: access,
    setupProjects: () => [{ id: "fixture", name: "Synthetic Project", path: "C:/private-fixture" }],
    operatorGuard: createOperatorRouteGuard({ policy, audit: () => {} }), ...over,
  });
  if (over.leadsRoot) app.router.route("/", createOrgApiRouter({ leadsRoot: over.leadsRoot, honoHost: "127.0.0.1" }));
  const server = serve({ hostname: "127.0.0.1", port: 0, fetch: app.router.fetch });
  await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  const serverPort = (server.address() as AddressInfo).port;

  function call(suffix: string, input?: unknown, headers: Record<string, string> = viaServe) {
    return new Promise<{ status: number | undefined; body: unknown; cache?: string }>((resolve, reject) => {
      const req = request({
        hostname: "127.0.0.1", port: serverPort, path: suffix.startsWith("/api/") ? suffix : base + suffix, method: input === undefined ? "GET" : "POST",
        headers: input === undefined ? headers : { origin, "content-type": "application/json", ...headers },
      }, (res) => {
        res.setEncoding("utf8");
        let body = "";
        res.on("data", (part: string) => { body += part; });
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(body), cache: res.headers["cache-control"] });
          } catch (err) {
            reject(err);
          }
        });
      });
      req.on("error", reject);
      req.end(input === undefined ? undefined : JSON.stringify(input));
    });
  }
  return { ...app, call, load, close: () => server.close(),
    setOwner: (login: string) => { node.User[42].LoginName = login; },
    tagHost: () => { node.Self.Tags.push("tag:shared"); },
    enableFunnel: () => { funnel = true; },
    moveBackend: () => { mapped = false; },
  };
}

describe("Leadwright setup through the private Tailscale HTTPS front", () => {
  it("reports narrower Claude folder trust and discloses the root only on verified request", async () => { // @covers FR-01.73
    const leadsRoot = mkdtempSync(path.join(tmpdir(), "synthetic-trust-"));
    const trusted = { hasTrustDialogAccepted: true };
    let projects = { [path.join(leadsRoot, "first", "work")]: trusted };
    const assistants = { first: makeAssistant("first"), archived: makeAssistant("archived", { status: "archived" }) };
    const readFileSync = vi.fn(() => JSON.stringify({ projects }));
    const app = await fixture({ leadsRoot, folderTrustDeps: { readFileSync }, readState: undefined });
    const route = "/api/org/assistants/claude-trust";
    try {
      readFileSync.mockImplementationOnce(() => { throw Object.assign(new Error("missing test profile"), { code: "ENOENT" }); });
      expect((await app.call(route, undefined, localBrowser)).body).toEqual({ state: "needed" });
      writeAssistants(leadsRoot, assistants);
      expect(await app.call(route, undefined, localBrowser)).toEqual({ status: 200, cache: "no-store", body: { state: "current_trusted" } });
      expect(readFileSync).toHaveBeenCalledTimes(2);
      writeAssistants(leadsRoot, { ...assistants, second: makeAssistant("second") });
      expect((await app.call(route + "?guidance=1")).body).toEqual({ state: "partial", folder: leadsRoot });
      projects = { [path.dirname(leadsRoot)]: trusted };
      expect((await app.call(route + "?guidance=1")).body).toEqual({ state: "root_trusted" });
      app.setOwner("second-owner@example.test");
      expect((await app.call(route + "?guidance=1")).status).toBe(403);
      expect((await app.call(route + "?guidance=1", undefined, { ...localBrowser, "x-shipwright-client": "other" })).status).toBe(403);
      expect(readFileSync).toHaveBeenCalledTimes(4);
      readFileSync.mockReturnValueOnce("invalid settings");
      expect((await app.call(route, undefined, localBrowser)).body).toEqual({ state: "unknown" });
      expect(app.runCli).not.toHaveBeenCalled();
    } finally {
      app.close();
      rmSync(leadsRoot, { recursive: true, force: true });
    }
  });

  // @covers FR-01.73
  it("uses the production socket and Serve headers for owner status, setup and folder extensions", async () => {
    const app = await fixture();
    try {
      app.runCli.mockResolvedValueOnce(ok({ setup: "missing", findings: [] }))
        .mockResolvedValue(ok({ setup: "ready", findings: [], operatorSecret: "never return" }));
      expect(await app.call("")).toEqual({
        status: 200, body: { setup: "missing", findings: [], canSetup: true,
          projects: [{ id: "fixture", name: "Synthetic Project" }] }, cache: "no-store",
      });
      expect((await app.call("", localOnly)).body).toEqual({ setup: "ready", findings: [] });
      expect((await app.call("/extend", extension)).body).toEqual({ setup: "ready", findings: [] });
      expect(app.runCli).toHaveBeenNthCalledWith(2, "C:/lw", ["setup", "init"], expect.objectContaining({
        input: { setup: expect.objectContaining({ port: 3847, localOnly: true, ipv6: false }) },
      }));
      expect(app.runCli).toHaveBeenNthCalledWith(3, "C:/lw", ["setup", "extend"], expect.objectContaining({
        input: { setup: { skillRoots: ["C:/Synthetic/Skills"], readableProjects: ["C:/Synthetic/Project"] } },
      }));
      expect(app.load).toHaveBeenCalledTimes(6);
    } finally {
      app.close();
    }
  });

  // @covers FR-01.73
  it("preserves direct local use and never treats a forwarded request as direct local", async () => {
    const app = await fixture();
    try {
      app.runCli.mockResolvedValue(ok({ setup: "ready", findings: [] }));
      expect((await app.call("", undefined, localBrowser)).body).toMatchObject({ canSetup: true });
      expect((await app.call("/extend", extension, { ...localBrowser, origin: localOrigin })).status).toBe(200);
      expect((await app.call("", undefined, { ...localBrowser, "sec-fetch-site": "" })).body).toMatchObject({
        canSetup: false, findings: ["setup-access-required"],
      });
      expect((await app.call("/extend", extension, { ...localBrowser, origin: localOrigin, "x-forwarded-for": "127.0.0.1" })).status).toBe(403);
      expect((await app.call("/extend", extension, { ...viaServe, host: localBrowser.host, origin: localOrigin })).status).toBe(403);
      expect((await app.call("/extend", extension, { ...localBrowser, origin })).status).toBe(403);
      expect(app.load).not.toHaveBeenCalled();
      expect(app.runCli).toHaveBeenCalledTimes(2);
    } finally {
      app.close();
    }
  });

  // @covers FR-01.73
  it("refuses strangers, absent identity, mismatched authority, cross-origin and absent intent", async () => {
    const app = await fixture();
    try {
      for (const headers of [
        { ...viaServe, "tailscale-user-login": "guest@example.test" },
        { ...viaServe, "tailscale-user-login": "" },
        { ...viaServe, host: otherAuthority, "x-forwarded-host": otherAuthority },
        { ...viaServe, "x-forwarded-host": otherAuthority },
        { ...viaServe, "x-forwarded-proto": "http" },
        { ...viaServe, "tailscale-funnel-request": "?1" },
      ]) {
        expect((await app.call("", undefined, headers)).body).toEqual({
          setup: "blocked", findings: ["setup-access-required"], canSetup: false, projects: [],
        });
        expect((await app.call("/extend", extension, headers)).status).toBe(403);
      }
      for (const headers of [
        { ...viaServe, origin: "https://another.example-tailnet.ts.net" },
        { ...viaServe, "sec-fetch-site": "same-site" },
        { ...viaServe, "x-shipwright-client": "other" },
        { ...viaServe, "sec-fetch-site": "" },
      ]) {
        expect((await app.call("", localOnly, headers)).status).toBe(403);
      }
      expect(app.runCli).not.toHaveBeenCalled();
    } finally {
      app.close();
    }
  });

  // @covers FR-01.73
  it.each(["owner", "funnel", "backend", "tag", "status-read"] as const)("rechecks %s after a successful status read", async (change) => {
    const app = await fixture();
    try {
      app.runCli.mockResolvedValue(ok({ setup: "ready", findings: [] }));
      expect((await app.call("")).body).toMatchObject({ canSetup: true });
      if (change === "owner") app.setOwner("replacement@example.test");
      if (change === "funnel") app.enableFunnel();
      if (change === "backend") app.moveBackend();
      if (change === "tag") app.tagHost();
      if (change === "status-read") app.load.mockRejectedValue(new Error("local status unavailable"));
      expect((await app.call("/extend", extension)).body).toEqual({ error: "setup-access-required" });
      expect((await app.call("")).body).toMatchObject({ canSetup: false, projects: [] });
      expect(app.runCli).toHaveBeenCalledTimes(1);
    } finally {
      app.close();
    }
  });
});

it("checks operator identity and dispatches only an exact session recovery request", async () => { // @covers FR-01.71
  const app = await fixture();
  const session = "12345678-1234-4123-8123-123456789abc";
  const url = "/api/org/assistants/watcher/codex-session/" + session;
  const inspected = { result: "inspected", revision: 4, candidates: ["C:/Synthetic/Scratch"], selected: [],
    incomplete: false, replayActive: false };
  try {
    app.runOperatorCli.mockResolvedValueOnce(ok({ session: { ...inspected, secret: "not part of the reply" } }));
    expect((await app.call(url, { action: "inspect" }, { ...viaServe, "tailscale-user-login": "other@example.test" })).status).toBe(403);
    expect((await app.call(url, { action: "replay", revision: 4 }, { ...viaServe, origin: "https://invalid.example" })).status).toBe(403);
    expect((await app.call(url, { action: "replay", revision: 4, folders: ["C:/Synthetic"] })).status).toBe(400);
    expect(app.runOperatorCli).not.toHaveBeenCalled();
    expect(await app.call(url, { action: "inspect" })).toEqual({ status: 200, body: inspected, cache: "no-store" });
    expect(app.runOperatorCli).toHaveBeenCalledWith("C:/lw", ["observation", "codex-session", session, "--assistant", "watcher"],
      expect.objectContaining({ input: { codexSession: { action: "inspect" } },
        requiredCommandUsage: "observation codex-session <session> --assistant <id> --stdin" }));
    app.runOperatorCli.mockResolvedValueOnce({ kind: "transport_failed", code: "command_unsupported", reason: "older installation", outcomeUnknown: false });
    expect((await app.call(url, { action: "replay", revision: 4 })).body).toEqual({ result: "unsupported" });
  } finally {
    app.close();
  }
});

// Set this to the built, pinned Leadwright checkout on authorized paired runners.
// Ordinary WebUI CI still covers the Serve guard and stored-state schema independently.
const pairedCheckout = process.env.SHIPWRIGHT_TEST_BUILT_LEADWRIGHT;

it.skipIf(!pairedCheckout)("finds a moved source and reads the first real historical watcher after a Serve create", async () => {
  const checkout = pairedCheckout!;
  expect(existsSync(path.join(checkout, "dist/scripts/leadwright.js"))).toBe(true);
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "lw-http-history-")));
  const leadsRoot = path.join(root, "leads");
  const sdkSessionsPath = path.join(root, "sdk-sessions.json");
  const configPath = path.join(leadsRoot, "daemon-config.json");
  const secretsDir = path.join(root, "secrets");
  const project = path.join(root, "approved");
  const outside = path.join(root, "scratch");
  const claude = path.join(root, "claude-config");
  const native = path.join(claude, "projects", "scratch");
  const session = "12345678-1234-4123-8123-123456789abc";
  const codex = path.join(root, "codex");
  const rollout = path.join(codex, "sessions", "2026", "12", "02", "rollout-2026-12-02T12-00-00-" + session + ".jsonl");
  const first = "2026-12-01T12:00:00.000Z";
  const later = "2026-12-02T12:00:00.000Z";
  const row = (cwd: string, timestamp: string) => JSON.stringify({
    type: "user", sessionId: session, cwd, timestamp, message: { role: "user", content: "Synthetic input." },
  });
  let app: Awaited<ReturnType<typeof fixture>> | undefined;
  try {
    for (const folder of [leadsRoot, secretsDir, project, outside, native, path.dirname(rollout)]) mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(secretsDir, "operator.secret"), randomBytes(32).toString("base64url"), { mode: 0o600 });
    writeFileSync(configPath, JSON.stringify({ leadsRoot, sdkSessionsPath, secretsDir, webuiBaseUrl: "http://127.0.0.1:1",
      readableProjects: [project], skillRoots: [], localOnly: true, syncRoots: [] }));
    writeFileSync(sdkSessionsPath, JSON.stringify({ schemaVersion: 4, sessions: {} }));
    writeFileSync(path.join(native, session + ".jsonl"), [row(outside, first), row(project, later), ""].join("\n"));
    const codexRow = (type: string, payload: object) => JSON.stringify({ type, payload, timestamp: later });
    writeFileSync(rollout, [
      codexRow("session_meta", { id: session, cwd: project, timestamp: later, source: "vscode", cli_version: "0.171.0" }),
      codexRow("event_msg", { type: "task_started", turn_id: "t", turn_attribution: { turn_id: "t", turn_trigger: "user" } }),
      codexRow("turn_context", { turn_id: "t", cwd: project }),
      codexRow("event_msg", { type: "user_message", message: "Synthetic input." }),
      codexRow("turn_context", { turn_id: "t", cwd: outside }),
      codexRow("event_msg", { type: "user_message", message: "Synthetic scratch input." }), "",
    ].join("\n"));
    vi.stubEnv("CODEX_HOME", codex);
    vi.stubEnv("CLAUDE_CONFIG_DIR", claude);
    vi.stubEnv("LEADWRIGHT_DAEMON_CONFIG", configPath);
    app = await fixture({ leadsRoot, sdkSessionsPath, leadwrightCheckoutRoot: checkout, readState: undefined,
      runCli: runLeadwrightCli, runOperatorCli: runLeadwrightOperatorCli, checkContract: undefined });
    expect(await app.call("/api/org/assistants/create-availability")).toMatchObject({ status: 200, body: { availability: "cli_ready" } });
    const lookup = { client: "claude", project, session, readRoots: [project], protectedReadRoots: [] };
    expect(await app.call("/api/org/assistants/observation-history-source", lookup, { ...viaServe, origin: "https://invalid.example" })).toMatchObject({ status: 403 });
    expect(await app.call("/api/org/assistants/observation-history-source", lookup)).toMatchObject({
      status: 200, body: { status: "available", project, firstAt: later, lastAt: later },
    });
    const sources = (kind: "now" | "all") => ({
      claude: { mode: "sessions", sessions: [{ sessionId: session, project, history: { start: { kind } } }] },
      codex: { mode: "sessions", sessions: [{ threadId: session, project, history: { start: { kind } } }] },
    });
    const created = await app.call("/api/org/assistants", { id: "watcher", watcher: true, startDaemon: false, record: {
      name: "Synthetic watcher", reports_to: null, readRoots: [project], protectedReadRoots: [],
      budget: { usd: 0, window: "rolling-7d" }, observationSources: sources("now"),
    } });
    expect(created).toMatchObject({ status: 200, body: { id: "watcher", stage: "watches" } });
    expect(await app.call("/api/org/org-chart")).toMatchObject({ status: 200 });
    expect(await app.call("/api/org/assistants/create-availability")).toMatchObject({ status: 200, body: { availability: "present" } });
    const scope = "/api/org/assistants/watcher/observation-scope";
    expect(await app.call(scope)).toMatchObject({ status: 200, body: { rev: 1, sources: sources("now") } });
    expect(await app.call(scope, { rev: 1, sources: sources("all") })).toMatchObject({ status: 200, body: { saved: true } });
    expect(await app.call(scope)).toMatchObject({ status: 200, body: { rev: 2, sources: sources("all") } });
    const recovery = "/api/org/assistants/watcher/codex-session/" + session;
    const inspection = await app.call(recovery, { action: "inspect" });
    expect(inspection).toMatchObject({ status: 200, body: { result: "inspected", revision: 2, candidates: [expect.stringMatching(/scratch$/)] } });
    const folders = (inspection.body as { candidates: string[] }).candidates;
    expect(await app.call(recovery, { action: "save-folders", revision: 2, folders }))
      .toMatchObject({ status: 200, body: { result: "saved", revision: 3 } });
    expect(await app.call(recovery, { action: "replay", revision: 3 }))
      .toMatchObject({ status: 200, body: { result: "queued", revision: 4 } });
    const after = await app.call(scope);
    expect(after).toMatchObject({ status: 200, body: { rev: 4, sources: sources("all") } });
    expect(JSON.stringify(after.body)).not.toContain("supplemental");
    expect(JSON.stringify(after.body)).not.toContain("replay");
    expect(await app.call("/api/org/org-chart")).toMatchObject({ status: 200 });
  } finally {
    app?.close();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
