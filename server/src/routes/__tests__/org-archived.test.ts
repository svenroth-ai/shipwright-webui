/*
 * org-archived.test.ts — the Org page's archived assistants and their restore
 * (assistant-sessions WU 14A, AS-18, brief 2a.13): the list from Leadwright's
 * state file, `state restore --preview` through WU B2's client, and the
 * restore with the operator secret behind the operator-route guard. Every
 * test writes into its own temp leadsRoot; the CLI runs over a scripted
 * spawn, so no real Leadwright process starts and no real secret is read.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";

import { registerArchivedRoutes, type ArchivedRouteDeps } from "../org-archived.js";
import { createCliReadLimiter } from "../org-cli-read-gate.js";
import { createOrgApiRouter } from "../org.js";
import { runLeadwrightCli, runLeadwrightOperatorCli } from "../../core/leadwright-cli-client.js";
import { CHECKOUT, contractReply, refusal, scriptedSpawn, secretDeps, SECRET, type Scripted } from "../../core/leadwright-cli-client.test-fixtures.js";
import { createOperatorRouteGuard, type OperatorRouteAuditEntry } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { leadwrightStateDoc, makeAssistant, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";

const ASSISTANTS = {
  planner: makeAssistant("planner", { name: "Content planner", status: "archived", statusBeforeArchive: "active", stage: "acts", rev: 7 }),
  writer: makeAssistant("writer", { name: "Content writer", wake: { event: { type: "output_approved", from: "planner" } } }),
  publisher: makeAssistant("publisher", { name: "Content publisher" }),
  reader: makeAssistant("reader", { name: "A reader", status: "archived", statusBeforeArchive: "inactive" }),
};

let leadsRoot: string;
beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "org-archived-"));
  writeLeadwrightState(leadsRoot, leadwrightStateDoc(ASSISTANTS));
});
afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});

function scripted(replies: Scripted[]) {
  const { spawn, calls } = scriptedSpawn(replies);
  const runCli: typeof runLeadwrightCli = (root, args, options) => runLeadwrightCli(root, args, { ...options, spawn: spawn as never });
  const runOperatorCli: typeof runLeadwrightOperatorCli = (root, args, options) =>
    runLeadwrightOperatorCli(root, args, { ...options, spawn: spawn as never, secretDeps });
  return { runCli, runOperatorCli, calls };
}

const audit: OperatorRouteAuditEntry[] = [];
// Dev mode (`--vite-dev`, passed by npm run dev): the page is served by Vite on 5173, an own origin.
const guard = createOperatorRouteGuard({ policy: resolveTrustedOrigins({}, undefined, { viteDev: true }), audit: (e) => audit.push(e) });

function app(extra: Partial<ArchivedRouteDeps> = {}) {
  const hono = new Hono();
  registerArchivedRoutes(hono, { leadsRoot, leadwrightCheckoutRoot: CHECKOUT, cliReads: createCliReadLimiter(), operatorRouteGuard: guard, ...extra });
  return hono;
}

const PAGE = { "Sec-Fetch-Site": "same-origin", Origin: "http://localhost:5173", "Content-Type": "application/json" };
const restoreBody = (rev: unknown) => ({ method: "POST", headers: PAGE, body: JSON.stringify({ rev }) });

const previewReply = (subscribers: string[], stage = "acts") => ({
  contractVersion: 1, ok: true, command: "state restore --preview", id: "planner", status: "archived", stage, statusAfterRestore: "inactive", subscribers,
});
const restoredReply = { contractVersion: 1, ok: true, command: "state restore", id: "planner", changed: true, assistant: { ...ASSISTANTS.planner, rev: 8, status: "inactive" } };

describe("GET /api/org/archived — the archived assistants", () => {
  // @covers FR-01.71
  it("lists every archived assistant by name with its stage and rev, and none of the chart's", async () => {
    const res = await app().request("/api/org/archived");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      archived: [
        { id: "reader", name: "A reader", stage: "watches", rev: 1 },
        { id: "planner", name: "Content planner", stage: "acts", rev: 7 },
      ],
    });
  });

  // @covers FR-01.71
  it("answers 404 leadwright_absent with no state file (the presence signal), and is mounted on /api/org", async () => {
    rmSync(path.join(leadsRoot, "leadwright.json"));
    const res = await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/archived");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "leadwright_absent" });
  });
});

describe("GET /api/org/archived/:id/restore-preview — `leadwright state restore --preview`", () => {
  // @covers FR-01.71
  it("returns the stage it comes back with and its subscribers by name", async () => {
    const { runCli, calls } = scripted([{ stdout: previewReply(["writer", "gone-one"]), code: 0 }]);
    const res = await app({ runCli }).request("/api/org/archived/planner/restore-preview");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: "planner",
      rev: 7,
      stage: "acts",
      subscribers: [
        { id: "writer", name: "Content writer" },
        { id: "gone-one", name: "gone-one" },
      ],
    });
    expect(calls[0].args.slice(1)).toEqual(["state", "restore", "planner", "--preview"]);
    expect(calls[0].stdin).toBe("");
  });

  // @covers FR-01.71
  it("never runs the CLI for an id that is malformed, unknown or not archived", async () => {
    const { runCli, calls } = scripted([]);
    expect((await app({ runCli }).request("/api/org/archived/-rf/restore-preview")).status).toBe(400);
    expect((await app({ runCli }).request("/api/org/archived/nobody/restore-preview")).status).toBe(404);
    const live = await app({ runCli }).request("/api/org/archived/writer/restore-preview");
    expect(live.status).toBe(409);
    expect(await live.json()).toEqual({ error: "not_archived" });
    expect(calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it("refuses a reply with an unknown stage or without the subscribers (502), and maps a refusal by its exit code", async () => {
    const odd = scripted([{ stdout: { ...previewReply([]), stage: "rules" }, code: 0 }]);
    expect((await app({ runCli: odd.runCli }).request("/api/org/archived/planner/restore-preview")).status).toBe(502);
    const noSubs = scripted([{ stdout: { ...previewReply([]), subscribers: "writer" }, code: 0 }]);
    expect((await app({ runCli: noSubs.runCli }).request("/api/org/archived/planner/restore-preview")).status).toBe(502);
    const invalid = scripted([{ stdout: { ...refusal("invalid-state"), command: "state restore --preview" }, code: 7 }]);
    const res = await app({ runCli: invalid.runCli }).request("/api/org/archived/planner/restore-preview");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "invalid_state" });
    expect((await app({ leadwrightCheckoutRoot: undefined }).request("/api/org/archived/planner/restore-preview")).status).toBe(503);
  });

  // @covers FR-01.71
  it("answers 409 changed_meanwhile when the preview's stage is not the stage of the record whose rev it would pair with", async () => {
    // A shared preview run started on an older archive (watches) answers a caller that read the newer one (acts):
    // pairing rev 7 with watches would let the page skip the confirmation.
    const { runCli } = scripted([{ stdout: previewReply(["writer"], "watches"), code: 0 }]);
    const res = await app({ runCli }).request("/api/org/archived/planner/restore-preview");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "changed_meanwhile", retryable: true });
  });
});

describe("POST /api/org/archived/:id/restore — `leadwright state restore` with the operator secret", () => {
  // @covers FR-01.71
  it("restores with the shown rev as If-Match and the secret on stdin only; it comes back inactive with its old stage", async () => {
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: restoredReply, code: 0 }]);
    const res = await app({ runOperatorCli }).request("/api/org/archived/planner/restore", restoreBody(7));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "planner", status: "inactive", stage: "acts" });
    expect(calls[0].args.slice(1)).toEqual(["contract"]);
    expect(calls[1].args.slice(1)).toEqual(["state", "restore", "planner", "--if-match", "7", "--stdin"]);
    expect(JSON.parse(calls[1].stdin)).toEqual({ operatorSecret: SECRET });
    expect(calls[1].args.join(" ")).not.toContain(SECRET);
  });

  // @covers FR-01.71
  it("is refused by the operator-route guard from another site, without Origin, or with no guard wired, before anything runs", async () => {
    const { runOperatorCli, calls } = scripted([]);
    const crossSite = await app({ runOperatorCli }).request("/api/org/archived/planner/restore", {
      ...restoreBody(7), headers: { ...PAGE, "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);
    expect(await crossSite.json()).toMatchObject({ error: "operator_route_refused" });
    const { Origin: _origin, ...noOrigin } = PAGE;
    expect((await app({ runOperatorCli }).request("/api/org/archived/planner/restore", { ...restoreBody(7), headers: noOrigin })).status).toBe(403);
    const unwired = await app({ runOperatorCli, operatorRouteGuard: undefined }).request("/api/org/archived/planner/restore", restoreBody(7));
    expect(unwired.status).toBe(503);
    expect(await unwired.json()).toEqual({ error: "operator_route_unavailable" });
    expect(calls).toHaveLength(0);
    expect(audit.some((e) => e.outcome === "refused" && e.path === "/api/org/archived/planner/restore")).toBe(true);
  });

  // Operator decision 2026-12-01 (WU 4A3): plain http sends a trusted Origin and no Sec-Fetch-Site.
  // @covers FR-01.71
  it("on plain http (trusted Origin, no Sec-Fetch-Site) restores; with no Origin at all it is refused", async () => {
    const { Origin, "Content-Type": json } = PAGE;
    const plain = scripted([contractReply(), { stdout: restoredReply, code: 0 }]);
    const ok = await app({ runOperatorCli: plain.runOperatorCli }).request("/api/org/archived/planner/restore", { ...restoreBody(7), headers: { Origin, "Content-Type": json } });
    expect(ok.status).toBe(200);
    const none = scripted([]);
    const refused = await app({ runOperatorCli: none.runOperatorCli }).request("/api/org/archived/planner/restore", { ...restoreBody(7), headers: { "Content-Type": json } });
    expect(refused.status).toBe(403);
    // Operator decision 2026-12-02: only the WebUI's own origin counts there; loopback on another port is refused.
    const otherPort = await app({ runOperatorCli: none.runOperatorCli }).request("/api/org/archived/planner/restore", { ...restoreBody(7), headers: { Origin: "http://localhost:8080", "Content-Type": json } });
    expect(otherPort.status).toBe(403);
    expect(await otherPort.json()).toEqual({ error: "operator_route_refused", reason: "origin_untrusted" });
    expect(none.calls).toHaveLength(0);
  });

  // @covers FR-01.71
  it("answers 412 when the record changed since the list was read, without forwarding Leadwright's text or record", async () => {
    const conflict = { ...refusal("conflict"), command: "state restore", error: { code: "conflict", message: "rev 8 at C:/leads/leadwright.json", current: { rev: 8 } } };
    const { runOperatorCli } = scripted([contractReply(), { stdout: conflict, code: 4 }]);
    const res = await app({ runOperatorCli }).request("/api/org/archived/planner/restore", restoreBody(7));
    expect(res.status).toBe(412);
    expect(await res.json()).toEqual({ error: "conflict" });
  });

  // @covers FR-01.71
  it("refuses a missing or malformed rev, an assistant that is not archived, and a reply that does not say inactive", async () => {
    const { runOperatorCli, calls } = scripted([contractReply(), { stdout: { ...restoredReply, assistant: { ...restoredReply.assistant, status: "active" } }, code: 0 }]);
    expect((await app({ runOperatorCli }).request("/api/org/archived/planner/restore", restoreBody("7"))).status).toBe(400);
    expect((await app({ runOperatorCli }).request("/api/org/archived/planner/restore", restoreBody(0))).status).toBe(400);
    expect((await app({ runOperatorCli }).request("/api/org/archived/writer/restore", restoreBody(1))).status).toBe(409);
    expect(calls).toHaveLength(0);
    const odd = await app({ runOperatorCli }).request("/api/org/archived/planner/restore", restoreBody(7));
    expect(odd.status).toBe(502);
    expect(await odd.json()).toEqual({ error: "leadwright_reply_invalid", outcomeUnknown: true });
  });

  // @covers FR-01.71
  it("a failure Leadwright says was applied is answered as an unknown outcome, so the page re-reads", async () => {
    const failed = { ...refusal("failed"), command: "state restore", error: { code: "failed", message: "x", applied: true } };
    const { runOperatorCli } = scripted([contractReply(), { stdout: failed, code: 1 }]);
    const res = await app({ runOperatorCli }).request("/api/org/archived/planner/restore", restoreBody(7));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "leadwright_failed", outcomeUnknown: true });
  });

  // @covers FR-01.71
  it("on the real /api/org router without a wired guard, the restore runs nothing and answers 503", async () => {
    const res = await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1", leadwrightCheckoutRoot: CHECKOUT }).request(
      "/api/org/archived/planner/restore",
      restoreBody(7),
    );
    expect(res.status).toBe(503);
  });
});
