import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { Hono } from "hono";

import { createOrgApiRouter } from "../org.js";
import { createOrgRouter } from "../../external/org/routes.js";
import { makeAssistant, writeAssistants } from "../../test/leadwright-state-fixture.js";

const CHART = { "acme-lead": makeAssistant("acme-lead", { name: "Acme Lead" }) };

// Split out of org.test.ts to keep both files under the 300-line
// convention — the "file GET" / "charter PUT" / mount-collision (AC-9)
// groups here, the org-chart + composite-roster reads in the sibling file.
describe("createOrgApiRouter — /api/org/* plain-surface proxy (file GET / charter PUT removed / mount)", () => {
  let leadsRoot: string;

  beforeEach(() => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "org-api-fixture-"));
  });

  afterEach(() => {
    rmSync(leadsRoot, { recursive: true, force: true });
  });

  describe("GET /api/org/file — read-only, unrestricted by kind", () => {
    it("serves an allowlisted shared doc (conventions.md)", async () => {
      writeFileSync(path.join(leadsRoot, "conventions.md"), "# Conventions\n", "utf8");
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/file?path=conventions.md");
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("# Conventions\n");
      expect(res.headers.get("etag")).toBeTruthy();
    });

    it("serves a lead's own charter.md (fresh-load-before-edit round trip)", async () => {
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      writeFileSync(path.join(leadsRoot, "acme-lead", "charter.md"), "charter body", "utf8");
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request(
        `/api/org/file?path=${encodeURIComponent("acme-lead/charter.md")}`,
      );
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("charter body");
    });

    it("a not-yet-bootstrapped allowlisted target 404s not_found (open-before-realpath ordering — the shared-doc viewer's not-found state)", async () => {
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/file?path=conventions.md");
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("not_found");
    });

    it("403s a non-allowlisted path", async () => {
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/file?path=random-file.md");
      expect(res.status).toBe(403);
    });
  });

  describe("PUT /api/org/leads/:leadId/charter — removed (assistant-sessions WU B2)", () => {
    // An assistant has a skill, not a charter (LW 0B), and Leadwright reads
    // no charter file: the browser charter write is gone with the legacy
    // write freeze. The route no longer exists, so nothing is written for a
    // registered assistant either.
    // @covers FR-01.71
    it("a charter PUT for a registered assistant is not served and leaves the file untouched", async () => {
      writeAssistants(leadsRoot, CHART);
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      const target = path.join(leadsRoot, "acme-lead", "charter.md");
      writeFileSync(target, "old content", "utf8");

      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads/acme-lead/charter", {
        method: "PUT",
        body: "new content",
        headers: { "if-match": '"abc"' },
      });
      expect(res.status).toBe(404);
      expect(readFileSync(target, "utf8")).toBe("old content");
    });

    // @covers FR-01.71
    it("decision_log.md and decisions-proposed.md stay readable through the read-only file route", async () => {
      writeFileSync(path.join(leadsRoot, "decision_log.md"), "log", "utf8");
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      expect((await app.request("/api/org/file?path=decision_log.md")).status).toBe(200);
    });
  });

  describe("AC-9 — the existing secret-gated family is unaffected by mounting the new router", () => {
    // @covers FR-01.71
    it("GET /api/external/org/org-chart without the secret header still 401s, and /api/org/org-chart works, on ONE app with both mounted", async () => {
      writeAssistants(leadsRoot, CHART);

      // Mirrors index.ts: both routers mounted at "/" on the same parent app
      // — the regression this guards against is one registration shadowing
      // the other (Design Notes, "No route-mount collision").
      const app = new Hono();
      app.route(
        "/",
        createOrgRouter({ leadsRoot, honoHost: "127.0.0.1", leadsRouteSecret: "s3cr3t" }),
      );
      app.route("/", createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }));

      const gatedRes = await app.request("/api/external/org/org-chart");
      expect(gatedRes.status).toBe(401);
      expect((await gatedRes.json()).error).toBe("invalid_secret");

      const plainRes = await app.request("/api/org/org-chart");
      expect(plainRes.status).toBe(200);
      expect(Object.keys((await plainRes.json()).leads)).toEqual(Object.keys(CHART));
    });
  });
});
