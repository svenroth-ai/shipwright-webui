/*
 * external-routes-wiring.test.ts — CI diff-coverage gap fix (Diff coverage
 * gate, iterate-2026-09-07-leadwright-setup-wizard): the args-construction
 * factory extracted from index.ts (bloat-ceiling split) had zero direct
 * coverage — only exercised transitively by booting the whole server.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, vi } from "vitest";

import { buildExternalRoutesArgs } from "./external-routes-wiring.js";
import type { ExternalRoutesWiringDeps } from "./external-routes-wiring.js";
import type { ProjectManager } from "./core/project-manager.js";
import type { ServerConfig } from "./config.js";
import { START_ROUTE } from "./external/assistant-start/start-route.js";
import { OPERATOR_ROUTE_AUDIT_FILE } from "./lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "./lib/resolveTrustedOrigins.js";
import { PtyManager } from "./terminal/pty-manager.js";

function deps(overrides: Partial<ExternalRoutesWiringDeps> = {}): ExternalRoutesWiringDeps {
  const projectManager = {
    getAll: () => [
      { id: "p1", synthesized: false },
      { id: "unassigned", synthesized: true },
    ],
    getById: (id: string) => {
      if (id === "p1") {
        return {
          id: "p1",
          name: "Project One",
          path: "/abs/p1",
          profile: "node",
          synthesized: false,
          settings: { color: "blue", other: "dropped" },
        };
      }
      if (id === "unassigned") {
        return { id: "unassigned", name: "Unassigned", path: "/abs/u", synthesized: true };
      }
      return undefined;
    },
  } as unknown as ProjectManager;

  const ptyManager = {
    get: vi.fn().mockReturnValue("pty-1"),
    kill: vi.fn(),
    peekTerminalText: vi.fn().mockReturnValue("hello"),
    stoppingSince: vi.fn().mockReturnValue(1234),
    preflight: vi.fn().mockResolvedValue("preflight-sentinel"),
  };

  return {
    sdkSessionsStore: { marker: "store" } as never,
    sessionWatcher: { marker: "watcher" } as never,
    projectManager,
    previewManager: { marker: "preview" } as never,
    scrollbackStore: { clearBestEffort: vi.fn() } as never,
    snapshotStore: { clearBestEffort: vi.fn() } as never,
    ptyManager: ptyManager as never,
    honoHost: "localhost",
    config: {
      leadsRoot: "/abs/leads",
      leadsRouteSecret: "secret",
      leadwrightCheckoutRoot: "/abs/leadwright",
    } as unknown as ServerConfig,
    ...overrides,
  };
}

describe("buildExternalRoutesArgs", () => {
  it("passes store, watcher, previewManager and honoHost through unchanged", () => {
    const d = deps();
    const args = buildExternalRoutesArgs(d);
    expect(args.store).toBe(d.sdkSessionsStore);
    expect(args.watcher).toBe(d.sessionWatcher);
    expect(args.previewManager).toBe(d.previewManager);
    expect(args.honoHost).toBe("localhost");
  });

  it("getKnownProjectIds excludes the synthesized row", () => {
    const args = buildExternalRoutesArgs(deps());
    expect(args.getKnownProjectIds()).toEqual(new Set(["p1"]));
  });

  it("getProjectById returns a trimmed view (only settings.color) and skips synthesized rows", () => {
    const args = buildExternalRoutesArgs(deps());
    const view = args.getProjectById!("p1");
    expect(view).toEqual({
      id: "p1",
      name: "Project One",
      path: "/abs/p1",
      profile: "node",
      synthesized: false,
      settings: { color: "blue" },
    });
    expect(args.getProjectById!("unassigned")).toBeUndefined();
    expect(args.getProjectById!("nope")).toBeUndefined();
  });

  it("scrollbackClearBestEffort / snapshotClearBestEffort delegate to the stores", () => {
    const d = deps();
    const args = buildExternalRoutesArgs(d);
    args.scrollbackClearBestEffort!("t1");
    args.snapshotClearBestEffort!("t1");
    expect((d.scrollbackStore as unknown as { clearBestEffort: ReturnType<typeof vi.fn> }).clearBestEffort).toHaveBeenCalledWith("t1");
    expect((d.snapshotStore as unknown as { clearBestEffort: ReturnType<typeof vi.fn> }).clearBestEffort).toHaveBeenCalledWith("t1");
  });

  it("wraps ptyManager to expose only get/kill/peekTerminalText", () => {
    const d = deps();
    const args = buildExternalRoutesArgs(d);
    expect(args.ptyManager.get("t1")).toBe("pty-1");
    expect(args.ptyManager.peekTerminalText!("t1")).toBe("hello");
    args.ptyManager.kill!("t1");
    expect((d.ptyManager as unknown as { kill: ReturnType<typeof vi.fn> }).kill).toHaveBeenCalledWith("t1");
  });

  it("also hands the chat <-> terminal switch what it needs of the pty: stoppingSince, preflight", async () => { // @covers FR-01.86
    const d = deps();
    const args2 = buildExternalRoutesArgs(d);
    expect(args2.ptyManager.stoppingSince!("t1")).toBe(1234);
    await expect(args2.ptyManager.preflight!("t1")).resolves.toBe("preflight-sentinel");
    const m = d.ptyManager as unknown as { stoppingSince: ReturnType<typeof vi.fn>; preflight: ReturnType<typeof vi.fn> };
    expect(m.stoppingSince).toHaveBeenCalledWith("t1");
    expect(m.preflight).toHaveBeenCalledWith("t1");
  });

  it("carries leadsRoot / leadsRouteSecret / leadwrightCheckoutRoot from config", () => { // @covers FR-01.73
    const args = buildExternalRoutesArgs(deps());
    expect(args.leadsRoot).toBe("/abs/leads");
    expect(args.leadsRouteSecret).toBe("secret");
    expect(args.leadwrightCheckoutRoot).toBe("/abs/leadwright");
  });
});

describe("buildExternalRoutesArgs — the operator routes (assistant-sessions WU 4A1 + WU 10)", () => {
  // @covers FR-01.71
  it("mounts the fold route on the start router behind the operator-route guard, and both routes share ONE audit file", async () => {
    const registryDir = mkdtempSync(path.join(tmpdir(), "wu10-wiring-"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const args = buildExternalRoutesArgs(
        deps({
          ptyManager: new PtyManager({ spawn: () => ({}) as never }),
          sdkSessionsStore: { get: () => undefined } as never,
          config: { leadsRoot: path.join(registryDir, "leads"), registryDir, leadwrightCheckoutRoot: undefined } as unknown as ServerConfig,
          trustedOriginPolicy: resolveTrustedOrigins({}),
          honoHost: "127.0.0.1",
        }),
      );
      const router = args.assistantStart!.router;
      const headers = { "content-type": "application/json", "user-agent": "test" }; // no Origin and no Sec-Fetch-Site: refused (WU 4A3 plain-http rule)
      const fold = await router.request("/api/org/leads/planner/learnings/fold", { method: "POST", headers, body: JSON.stringify({ listHash: "0123456789abcdef" }) });
      expect(fold.status).toBe(403);
      expect(await fold.json()).toEqual({ error: "operator_route_refused", reason: "origin_missing" });
      // WU 14C: editing and removing a learnings line ride on the same router, guard and sink as the fold.
      const lineWrites = [
        ["/api/org/leads/planner/learnings/edit", JSON.stringify({ line: 1, hash: "0123456789abcdef", text: "words" })],
        ["/api/org/leads/planner/learnings/remove", JSON.stringify({ line: 1, hash: "0123456789abcdef" })],
      ] as const;
      for (const [route, body] of lineWrites) {
        const res = await router.request(route, { method: "POST", headers, body });
        expect(res.status, route).toBe(403);
        expect(await res.json(), route).toEqual({ error: "operator_route_refused", reason: "origin_missing" });
      }
      const start = await router.request(START_ROUTE.replace(":id", "t1"), { method: "POST", headers, body: "{}" });
      expect(start.status).toBe(403);
      // WU 6: the approval routes ride on the same router, guard and sink.
      const approvals = [
        ["/api/org/items/item-1/approve", "{}"],
        ["/api/org/items/item-1/decline", JSON.stringify({ reason: "no" })],
        ["/api/org/outputs/out-1/confirm", "{}"],
        ["/api/org/leads/planner/trust", JSON.stringify({ approver: "boss", trusted: true })],
        ["/api/org/tasks/task-1/watch", JSON.stringify({ assistant: "planner" })], // WU 12
      ] as const;
      for (const [route, body] of approvals) {
        const res = await router.request(route, { method: "POST", headers: { ...headers, "user-agent": "curl/8" }, body });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "operator_route_refused", reason: "origin_missing" });
      }
      // One sink: the second route's first write did not move the first one's live file to `.1`.
      const lines = readFileSync(path.join(registryDir, OPERATOR_ROUTE_AUDIT_FILE), "utf8").trim().split("\n");
      expect(lines.map((l) => JSON.parse(l).path)).toEqual([
        "/api/org/leads/planner/learnings/fold",
        ...lineWrites.map(([route]) => route),
        START_ROUTE.replace(":id", "t1"),
        ...approvals.map(([route]) => route),
      ]);
      expect(JSON.parse(lines[lines.length - 1]).userAgent).toBe("curl/8");
      expect(existsSync(path.join(registryDir, `${OPERATOR_ROUTE_AUDIT_FILE}.1`))).toBe(false);
    } finally {
      warn.mockRestore();
      rmSync(registryDir, { recursive: true, force: true });
    }
  });

  // @covers FR-01.71
  it("the wizard's two writes and the assistant page's Edit routes sit behind the same guard and write into the SAME audit file (WU 9A wiring, WU 9B)", async () => {
    const registryDir = mkdtempSync(path.join(tmpdir(), "wu9b-wiring-"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const args = buildExternalRoutesArgs(
        deps({
          ptyManager: new PtyManager({ spawn: () => ({}) as never }),
          sdkSessionsStore: { get: () => undefined } as never,
          config: { leadsRoot: path.join(registryDir, "leads"), registryDir, leadwrightCheckoutRoot: undefined } as unknown as ServerConfig,
          trustedOriginPolicy: resolveTrustedOrigins({}),
          honoHost: "127.0.0.1",
        }),
      );
      const start = args.assistantStart!.router;
      const wizard = args.assistantWizard!;
      const headers = { "content-type": "application/json", "user-agent": "curl/8" }; // no Origin, no Sec-Fetch-Site
      const writes: Array<[typeof start, string, string]> = [
        [wizard, "/api/org/assistants", JSON.stringify({ id: "planner", record: { name: "Planner" } })],
        [wizard, "/api/org/assistants/skill-check-task", JSON.stringify({ skill: "planner", control: true })],
        [start, "/api/org/leads/planner/settings/wake-output", JSON.stringify({ rev: 1, change: { wake: { schedule: "0 8 * * *" }, outputName: "plan" } })],
        [start, "/api/org/leads/planner/settings/stage", JSON.stringify({ rev: 1, change: { stage: "acts" } })],
      ];
      for (const [router, route, body] of writes) {
        const res = await router.request(route, { method: "POST", headers, body });
        expect(res.status, route).toBe(403);
        expect(await res.json()).toEqual({ error: "operator_route_refused", reason: "origin_missing" });
      }
      // A cross-site POST is refused too, with the code of the guard that answers it: the wizard's orgWriteGuard runs
      // BEFORE the operator guard there, so a cross-site wizard refusal is NOT in the operator audit (recorded, WU 14C);
      // the start router's routes run the operator guard first, so theirs are (asserted below).
      for (const [router, route, body] of writes) {
        const res = await router.request(route, { method: "POST", headers: { ...headers, origin: "https://evil.example", "sec-fetch-site": "cross-site" }, body });
        expect(res.status, route).toBe(403);
        expect((await res.json()).error, route).toBe(router === wizard ? "cross_site_refused" : "operator_route_refused");
      }
      const lines = readFileSync(path.join(registryDir, OPERATOR_ROUTE_AUDIT_FILE), "utf8").trim().split("\n").map((l) => JSON.parse(l));
      for (const [, route] of writes) expect(lines.some((l) => l.path === route && l.userAgent === "curl/8"), route).toBe(true);
      for (const [router, route] of writes) {
        if (router === wizard) continue;
        expect(lines.filter((l) => l.path === route && l.userAgent === "curl/8"), route).toHaveLength(2);
      }
      expect(existsSync(path.join(registryDir, `${OPERATOR_ROUTE_AUDIT_FILE}.1`))).toBe(false);
    } finally {
      warn.mockRestore();
      rmSync(registryDir, { recursive: true, force: true });
    }
  });
  // @covers FR-01.71
  it("says once at startup that the open profile lets every Origin reach the operator routes, and stays quiet otherwise", () => {
    const registryDir = mkdtempSync(path.join(tmpdir(), "wu6-open-log-"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const build = (env: NodeJS.ProcessEnv) =>
        buildExternalRoutesArgs(
          deps({
            ptyManager: new PtyManager({ spawn: () => ({}) as never }),
            sdkSessionsStore: { get: () => undefined } as never,
            config: { leadsRoot: path.join(registryDir, "leads"), registryDir, leadwrightCheckoutRoot: undefined } as unknown as ServerConfig,
            trustedOriginPolicy: resolveTrustedOrigins(env),
            honoHost: "127.0.0.1",
          }),
        );
      build({});
      expect(warn.mock.calls.filter((c) => String(c[0]).startsWith("[operator-routes]"))).toHaveLength(0);
      build({ HONO_HOST: "0.0.0.0" });
      const ours = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[operator-routes]"));
      expect(ours).toHaveLength(1);
      for (const route of ["start", "liveness", "fold", "approve", "decline", "confirm", "trust", "watch", "wizard", "edit", "restore"]) expect(ours[0]).toContain(route);
      // one any-origin line in all: the start wiring no longer writes its own duplicate
      expect(warn.mock.calls.filter((c) => /accept(s)? any (browser )?Origin/.test(String(c[0])))).toHaveLength(1);
    } finally {
      warn.mockRestore();
      rmSync(registryDir, { recursive: true, force: true });
    }
  });
});
