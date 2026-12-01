/*
 * org-docs.test.ts — split out of org.test.ts (which was at its 300-line
 * guideline) purely to stay under it. Covers the two new per-lead Docs-block
 * reads (`GET /api/org/leads/:leadId/learnings` and `.../audit`) — see
 * `lead-doc-read.ts` and `audit-log.ts` for why these are NOT part of the
 * six-target allowlist `org.test.ts`'s `GET /api/org/file` suite covers.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { createOrgApiRouter } from "../org.js";
import { makeAssistant, writeAssistants } from "../../test/leadwright-state-fixture.js";

function seedChart(leadsRoot: string, leadId: string) {
  writeAssistants(leadsRoot, { [leadId]: makeAssistant(leadId, { name: "Acme Lead" }) });
}

describe("createOrgApiRouter — per-lead Docs-block reads", () => {
  let leadsRoot: string;

  beforeEach(() => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "org-docs-fixture-"));
    // Code-review fix: the two routes covered here now refuse a
    // syntactically-valid but unregistered leadId (same posture as the
    // charter PUT route's `unknown_lead` fix) — every fixture below needs
    // its leadId registered in leadwright.json to reach the underlying read.
    seedChart(leadsRoot, "acme-lead");
  });

  afterEach(() => {
    rmSync(leadsRoot, { recursive: true, force: true });
  });

  it("403s unknown_lead for a valid-shaped but unregistered leadId, on both routes", async () => {
    const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
    const learningsRes = await app.request("/api/org/leads/ghost-lead/learnings");
    expect(learningsRes.status).toBe(403);
    expect((await learningsRes.json()).error).toBe("unknown_lead");

    const auditRes = await app.request("/api/org/leads/ghost-lead/audit");
    expect(auditRes.status).toBe(403);
    expect((await auditRes.json()).error).toBe("unknown_lead");
  });

  describe("GET /api/org/leads/:leadId/learnings", () => {
    it("404s not_found when the lead has no learnings.md yet", async () => {
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads/acme-lead/learnings");
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("not_found");
    });

    it("serves the lead's learnings.md", async () => {
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      writeFileSync(path.join(leadsRoot, "acme-lead", "learnings.md"), "learned things", "utf8");
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads/acme-lead/learnings");
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("learned things");
    });

    // @covers FR-01.71
    it("serves the file the assistant's learnings_path names below its own folder, never the guessed <id>/learnings.md (WU B2, WU 10)", async () => {
      writeAssistants(leadsRoot, {
        "acme-lead": makeAssistant("acme-lead", { name: "Acme Lead", learnings_path: "notes/acme.md" }),
      });
      mkdirSync(path.join(leadsRoot, "acme-lead", "notes"), { recursive: true });
      writeFileSync(path.join(leadsRoot, "acme-lead", "notes", "acme.md"), "the named file", "utf8");
      // Resolved below the assistant's folder, as Leadwright does (WU 10): never <leadsRoot>/notes/acme.md.
      mkdirSync(path.join(leadsRoot, "notes"), { recursive: true });
      writeFileSync(path.join(leadsRoot, "notes", "acme.md"), "the leads-root file", "utf8");
      writeFileSync(path.join(leadsRoot, "acme-lead", "learnings.md"), "the guessed default", "utf8");
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads/acme-lead/learnings");
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("the named file");
    });

    // @covers FR-01.71
    it("refuses an absolute or non-.md learnings_path instead of reading it", async () => {
      // The raw read prefixes `<id>/`, so keeping it inside the assistant's folder rests on the state schema refusing
      // drive letters, leading separators and `..` (502 from the reader): these cases pin that dependency.
      for (const bad of [path.join(leadsRoot, "x.md"), "notes/acme.txt", "../outside.md"]) {
        writeAssistants(leadsRoot, { "acme-lead": makeAssistant("acme-lead", { learnings_path: bad }) });
        const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
        const res = await app.request("/api/org/leads/acme-lead/learnings");
        expect([400, 502]).toContain(res.status);
      }
      for (const bad of ["C:x.md", String.raw`\outside.md`, "/outside.md", "notes/../../other/learnings.md"]) {
        writeAssistants(leadsRoot, { "acme-lead": makeAssistant("acme-lead", { learnings_path: bad }) });
        const res = await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/leads/acme-lead/learnings");
        expect(res.status).toBe(502);
      }
    });

    // @covers FR-01.71
    it("reads a learnings_path written with backslashes as the same file Leadwright reads", async () => {
      writeAssistants(leadsRoot, { "acme-lead": makeAssistant("acme-lead", { learnings_path: String.raw`notes\acme.md` }) });
      mkdirSync(path.join(leadsRoot, "acme-lead", "notes"), { recursive: true });
      writeFileSync(path.join(leadsRoot, "acme-lead", "notes", "acme.md"), "the named file", "utf8");
      const res = await createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" }).request("/api/org/leads/acme-lead/learnings");
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("the named file");
    });

    it("400s an invalid leadId", async () => {
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request(`/api/org/leads/${encodeURIComponent("../etc")}/learnings`);
      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/org/leads/:leadId/audit — bounded/paginated", () => {
    it("404s not_found when the lead has no audit.jsonl yet", async () => {
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads/acme-lead/audit");
      expect(res.status).toBe(404);
    });

    it("returns the newest entries first, capped at `limit`, with a nextCursor for older ones", async () => {
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      const lines = Array.from({ length: 5 }, (_, i) => JSON.stringify({ seq: i })).join("\n");
      writeFileSync(path.join(leadsRoot, "acme-lead", "audit.jsonl"), lines + "\n", "utf8");

      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads/acme-lead/audit?limit=2");
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.entries).toHaveLength(2);
      expect(body.entries[0].parsed).toEqual({ seq: 4 }); // newest first
      expect(body.entries[1].parsed).toEqual({ seq: 3 });
      expect(body.total).toBe(5);
      expect(body.nextCursor).toBe(2);

      const page2 = await app.request(`/api/org/leads/acme-lead/audit?limit=2&before=${body.nextCursor}`);
      const body2 = await page2.json();
      expect(body2.entries.map((e: { parsed: { seq: number } }) => e.parsed.seq)).toEqual([2, 1]);
      expect(body2.nextCursor).toBe(4);
    });

    it("keeps a malformed line as raw with parsed:null rather than failing the whole page", async () => {
      mkdirSync(path.join(leadsRoot, "acme-lead"), { recursive: true });
      writeFileSync(path.join(leadsRoot, "acme-lead", "audit.jsonl"), "{not json\n", "utf8");
      const app = createOrgApiRouter({ leadsRoot, honoHost: "127.0.0.1" });
      const res = await app.request("/api/org/leads/acme-lead/audit");
      const body = await res.json();
      expect(body.entries[0]).toEqual({ raw: "{not json", parsed: null });
    });
  });
});
