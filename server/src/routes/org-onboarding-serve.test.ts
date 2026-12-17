import { serve } from "@hono/node-server";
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

async function fixture() {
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
    operatorGuard: createOperatorRouteGuard({ policy, audit: () => {} }),
  });
  const server = serve({ hostname: "127.0.0.1", port: 0, fetch: app.router.fetch });
  await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  const serverPort = (server.address() as AddressInfo).port;

  function call(suffix: string, input?: unknown, headers: Record<string, string> = viaServe) {
    return new Promise<{ status: number | undefined; body: unknown; cache?: string }>((resolve, reject) => {
      const req = request({
        hostname: "127.0.0.1", port: serverPort, path: base + suffix, method: input === undefined ? "GET" : "POST",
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
