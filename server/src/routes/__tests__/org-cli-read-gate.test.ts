/*
 * org-cli-read-gate.test.ts — the brakes in front of every org GET that runs
 * Leadwright (assistant-sessions WU 14A, the MUST carried over from the 14B
 * doubt review): a cross-site or same-site request is refused before any
 * process starts; concurrent reads of the same (command, id) share one run;
 * past the global cap a read is refused with 429. Every test writes into its
 * own temp leadsRoot; no real Leadwright process ever runs (the CLI call is a
 * stub that counts its runs).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { cliReadKey, cliReadSiteGuard, createCliReadLimiter, DEFAULT_CLI_READ_MAX_IN_FLIGHT } from "../org-cli-read-gate.js";
import { registerAssistantPageRoutes } from "../org-assistant.js";
import { registerArchivedRoutes } from "../org-archived.js";
import { createOrgApiRouter } from "../org.js";
import type { LeadwrightCliOutcome, runLeadwrightCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT } from "../../core/leadwright-cli-client.test-fixtures.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-cli-read-gate-"));
  writeLeadwrightState(leadsRoot, leadwrightStateDoc({
    planner: makeAssistant("planner"),
    writer: makeAssistant("writer"),
    old: makeAssistant("old", { status: "archived", statusBeforeArchive: "active", stage: "acts" }),
  }));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

/** A CLI stub whose runs stay open until `release()`; counts every start. */
function heldCli() {
  const started: string[][] = [];
  const waiting: Array<() => void> = [];
  const runCli: typeof runLeadwrightCli = (_root, args) => {
    started.push(args);
    return new Promise<LeadwrightCliOutcome>((resolve) => {
      waiting.push(() => {
        const [group, sub, id] = args;
        const command = args.includes("--preview") ? `${group} ${sub} --preview` : `${group} ${sub}`;
        resolve({
          kind: "ok",
          reply: {
            contractVersion: 2, ok: true, command, id,
            skill: id, text: "# skill", underControl: true, changedSinceControl: false,
            status: "archived", stage: "acts", statusAfterRestore: "inactive", subscribers: [],
          },
        });
      });
    });
  };
  const release = () => waiting.splice(0).forEach((done) => done());
  return { runCli, started, release };
}

function appWith(runCli: typeof runLeadwrightCli, max = DEFAULT_CLI_READ_MAX_IN_FLIGHT) {
  const hono = new Hono();
  const cliReads = createCliReadLimiter(max);
  registerAssistantPageRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, runCli, cliReads });
  registerArchivedRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, runCli, cliReads });
  return hono;
}

const SPAWNING_GETS = ["/api/org/leads/planner/skill", "/api/org/leads/planner/skill-overview", "/api/org/leads/planner/control-status", "/api/org/archived/old/restore-preview"];

describe("cliReadSiteGuard — no Leadwright run for another site", () => {
  // @covers FR-01.71
  it.each(SPAWNING_GETS)("refuses %s from another website or another local port before anything runs", async (url) => {
    const { runCli, started } = heldCli();
    const hono = appWith(runCli);
    for (const site of ["cross-site", "same-site"]) {
      const res = await hono.request(url, { headers: { "Sec-Fetch-Site": site } });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "cross_site_refused" });
    }
    expect(started).toHaveLength(0);
  });

  // @covers FR-01.71
  it("refuses a request that carries Origin: null (a sandboxed frame), even without Fetch Metadata", async () => {
    const guarded = new Hono();
    guarded.get("/x", cliReadSiteGuard, (c) => c.text("ran"));
    const res = await guarded.request("/x", { headers: { Origin: "null" } });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "cross_site_refused" });
    expect((await guarded.request("/x", { headers: { Origin: "http://localhost:5173" } })).status).toBe(200);
  });

  // @covers FR-01.71
  it("lets the page's own request, a typed address and a caller without Fetch Metadata through", async () => {
    const guarded = new Hono();
    guarded.get("/x", cliReadSiteGuard, (c) => c.text("ran"));
    for (const headers of [{ "Sec-Fetch-Site": "same-origin" }, { "Sec-Fetch-Site": "none" }, { "Sec-Fetch-Site": "some-future-value" }, {}]) {
      expect((await guarded.request("/x", { headers })).status).toBe(200);
    }
  });

  // @covers FR-01.71
  it("is in front of the spawning GETs on the real /api/org router too", async () => {
    const router = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1", leadwrightCheckoutRoot: undefined });
    for (const url of SPAWNING_GETS) {
      expect((await router.request(url, { headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
    }
    // The reader-only GETs keep answering a cross-site read (they start no process).
    expect((await router.request("/api/org/archived", { headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(200);
  });
});

/**
 * GETs of the /api/org router that only read files and never start a process. A NEW GET must be added
 * either here (after checking it starts nothing) or behind `cliReadSiteGuard` and the limiter; the test
 * below fails until it is classified (external architecture review, WU 14A: the convention enforces itself).
 */
const READER_ONLY_GETS = new Set([
  "/api/org/org-chart",
  "/api/org/leads",
  "/api/org/threads",
  "/api/org/inventory",
  "/api/org/file",
  "/api/org/leads/:leadId/learnings",
  "/api/org/leads/:leadId/audit",
  "/api/org/leads/:leadId/page",
  "/api/org/archived",
  "/api/org/decisions/rejected-keys",
  "/api/org/domains",
  // WU 10: the Inbox's fold reminders, read from leadwright.json (no CLI).
  "/api/org/learning-fold-reminders",
  "/api/org/decisions/pending-learnings",
  "/api/org/leads/:leadId/observation-status",
]);

describe("every /api/org GET is classified", () => {
  // @covers FR-01.71
  it("each GET is either reader-only or carries the site guard in front of its handler", () => {
    const router = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const gets = router.routes.filter((r) => r.method === "GET");
    const paths = [...new Set(gets.map((r) => r.path))];
    const guarded = paths.filter((p) => gets.some((r) => r.path === p && r.handler === cliReadSiteGuard));
    const unclassified = paths.filter((p) => !READER_ONLY_GETS.has(p) && !guarded.includes(p));
    expect(unclassified).toEqual([]);
    expect(guarded.sort()).toEqual(["/api/org/archived/:leadId/restore-preview", "/api/org/assistant-items", "/api/org/leads/:leadId/control-status", "/api/org/leads/:leadId/messages", "/api/org/leads/:leadId/skill", "/api/org/leads/:leadId/skill-overview", "/api/org/tasks/:taskId/watch"]);
  });
});

describe("createCliReadLimiter — one run per (command, id), a global cap", () => {
  // @covers FR-01.71
  it("shares one Leadwright run between concurrent reads of the same assistant's skill", async () => {
    const { runCli, started, release } = heldCli();
    const hono = appWith(runCli);
    const pending = [1, 2, 3].map(() => hono.request("/api/org/leads/planner/skill"));
    await new Promise((r) => setImmediate(r));
    expect(started).toHaveLength(1);
    release();
    const answers = await Promise.all(pending);
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200]);
    // Once that run ended, the next read starts a fresh one (no stale cache).
    const again = hono.request("/api/org/leads/planner/skill");
    await new Promise((r) => setImmediate(r));
    expect(started).toHaveLength(2);
    release();
    expect((await again).status).toBe(200);
  });

  // @covers FR-01.71
  it("runs different reads in parallel up to the cap and refuses the next with 429 leadwright_busy", async () => {
    const { runCli, started, release } = heldCli();
    const hono = appWith(runCli, 2);
    const a = hono.request("/api/org/leads/planner/skill");
    const b = hono.request("/api/org/leads/writer/skill");
    await new Promise((r) => setImmediate(r));
    const refused = await hono.request("/api/org/leads/planner/control-status");
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "leadwright_busy", retryable: true });
    // A read joining a run already in flight is not refused by the cap.
    const joined = hono.request("/api/org/leads/planner/skill");
    await new Promise((r) => setImmediate(r));
    expect(started).toHaveLength(2);
    release();
    expect((await a).status).toBe(200);
    expect((await b).status).toBe(200);
    expect((await joined).status).toBe(200);
    // With the slots free again, the read refused before runs.
    const later = hono.request("/api/org/leads/planner/control-status");
    await new Promise((r) => setImmediate(r));
    release();
    expect((await later).status).toBe(200);
  });

  // @covers FR-01.71
  it("frees the slot when a run fails, and hands the failure to every caller that joined it", async () => {
    const limiter = createCliReadLimiter(1);
    let fail!: (err: Error) => void;
    const first = limiter.run("k", () => new Promise<string>((_, reject) => { fail = reject; }));
    const joined = limiter.run("k", () => Promise.resolve("never"));
    expect(limiter.inFlight()).toBe(1);
    fail(new Error("boom"));
    await expect(first).rejects.toThrow("boom");
    await expect(joined).rejects.toThrow("boom");
    expect(limiter.inFlight()).toBe(0);
    expect(await limiter.run("other", async () => "ok")).toEqual({ ok: true, value: "ok" });
  });
});

describe("cliReadKey - reads with different deadlines never share a run (WU 7 3f-bis, fixed in WU 12)", () => {
  // @covers FR-01.71
  it("the same command and id under another deadline is another key; no deadline keeps the plain key", () => {
    const args = ["message", "list", "--from", "writer"];
    expect(cliReadKey(args, 2_500)).not.toBe(cliReadKey(args, 45_000));
    expect(cliReadKey(args, 2_500)).toBe(cliReadKey(args, 2_500));
    expect(cliReadKey(args)).toBe(args.join("\u0000"));
    expect(cliReadKey(args, 2_500)).not.toBe(cliReadKey(args));
  });

  // @covers FR-01.71
  it("so a short-deadline read does not join a long-deadline run of the same read", async () => {
    const limiter = createCliReadLimiter(4);
    let starts = 0;
    let release!: () => void;
    const long = limiter.run(cliReadKey(["m"], 45_000), () => new Promise<string>((r) => { starts++; release = () => r("long"); }));
    const short = limiter.run(cliReadKey(["m"], 2_500), async () => { starts++; return "short"; });
    expect(await short).toEqual({ ok: true, value: "short" });
    release();
    expect(await long).toEqual({ ok: true, value: "long" });
    expect(starts).toBe(2);
  });
});
