/*
 * no-leadsroot-file-put.test.ts — assistant-sessions WU 14C acceptance (AC 3):
 * no caller writes under leadsRoot through the generic file PUT
 * (`PUT /api/external/org/file`, `file-write.ts`).
 *
 * What was grepped (WU 14C, direct calls, string literals, mocks and tests):
 *   - client: no module calls the PUT or even names `/api/external/org/file`;
 *     the one `/api/org/file` use is a GET of the shared decisions document.
 *   - server: the write core is registered by `external/org/routes.ts` and
 *     used by nothing else; `commit-writes.ts` (lead creation) is gone since WU
 *     B2, and charter, org-chart, daemon-config and leadwright.json writes
 *     answer 409 "moved to leadwright.json".
 *   - learnings: edited and removed only through `leadwright learning
 *     edit|remove` (`routes/org-learning-lines.ts`), never a file write.
 *
 * KEPT, with its reason: the secret-gated route itself, narrowed to the five
 * shared organisation documents (conventions, principal, AGENTS, decision log,
 * proposed decisions). None is an assistant's own file (learnings, skill,
 * state, charter), but Leadwright's daemon also writes the last two, which is
 * why the route takes the same decisions lock as the daemon (`file-write.ts`
 * `withDecisionsLock`). The route is part of the external API contract
 * (`__tests__/api-contract-baseline.json` pins it as `org.file_put`), so
 * removing it is a contract change of its own, not part of this unit. No
 * assistant file (learnings, skill, state, charter) is on its allowlist, which
 * the behaviour test below pins.
 *
 * The scan is over CODE, not prose: comments are stripped before matching.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ORG_ALLOWLIST_LITERALS } from "../_helpers.js";
import { orgFileWriteCore } from "../file-write.js";
import { fileFingerprint } from "../../file/_helpers.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_SRC = path.resolve(HERE, "..", "..", "..");
const CLIENT_SRC = path.resolve(SERVER_SRC, "..", "..", "client", "src");

const isTest = (rel: string) => /\.test\.tsx?$|\.test-fixtures\.tsx?$|(^|\/)__tests__\/|(^|\/)test\//.test(rel);

function sources(root: string): Array<{ rel: string; code: string }> {
  const out: Array<{ rel: string; code: string }> = [];
  const walk = (dir: string) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name !== "node_modules") walk(abs);
      } else if (/\.tsx?$/.test(ent.name)) {
        const rel = path.relative(root, abs).split(path.sep).join("/");
        if (!isTest(rel)) out.push({ rel, code: stripComments(readFileSync(abs, "utf8")) });
      }
    }
  };
  walk(root);
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .filter((line) => !/^\s*\/\//.test(line))
    .map((line) => line.replace(/\s\/\/\s.*$/, ""))
    .join("\n");
}

describe("WU 14C — no caller writes under leadsRoot through the generic file PUT", () => {
  const client = sources(CLIENT_SRC);
  const server = sources(SERVER_SRC);

  // @covers FR-01.71
  it("scans a real, non-trivial set of client and server modules (an empty scan must never pass)", () => {
    expect(client.length).toBeGreaterThan(100);
    expect(server.length).toBeGreaterThan(100);
    expect(client.map((f) => f.rel)).toContain("lib/learningsApi.ts");
    expect(server.map((f) => f.rel)).toContain("external/org/file-write.ts");
  });

  // @covers FR-01.71
  it("no client module names the external org file route, and none that names the org file route uses a write method", () => {
    expect(client.filter((f) => /external\/org\/file/.test(f.code)).map((f) => f.rel)).toEqual([]);
    const writers = client.filter((f) => /\/org\/file/.test(f.code) && /\b(PUT|PATCH|DELETE)\b/.test(f.code));
    expect(writers.map((f) => f.rel)).toEqual([]);
  });

  // @covers FR-01.71
  it("the learnings client sends only GET and POST: every change goes through the CLI routes", () => {
    const api = client.find((f) => f.rel === "lib/learningsApi.ts");
    expect(api).toBeDefined();
    expect(api!.code).not.toMatch(/\b(PUT|PATCH|DELETE)\b/);
    expect(api!.code).toMatch(/learnings\/\$\{tail\}|learningsUrl\(id, "edit"\)/);
  });

  // @covers FR-01.71
  it("the file PUT's write core is registered by the org routes and used by no other server module", () => {
    const users = server.filter((f) => /\b(registerOrgFileWrite|orgFileWriteCore|performWrite)\b/.test(f.code)).map((f) => f.rel);
    expect(users).toEqual(["external/org/file-write-core.ts", "external/org/file-write.ts", "external/org/routes.ts"]);
    // And nothing calls the route over HTTP from inside the server.
    expect(server.filter((f) => /\/api\/external\/org\/file/.test(f.code)).map((f) => f.rel)).toEqual(["external/org/file-read.ts", "external/org/file-write.ts"]);
  });

  // @covers FR-01.71
  it("lead creation's commit-writes module is gone and no module imports it", () => {
    expect(server.map((f) => f.rel).filter((rel) => rel.endsWith("commit-writes.ts"))).toEqual([]);
    expect(server.filter((f) => /commit-writes/.test(f.code)).map((f) => f.rel)).toEqual([]);
  });
});

describe("WU 14C — what the kept file PUT can still write", () => {
  let leadsRoot: string;
  beforeEach(() => {
    leadsRoot = mkdtempSync(path.join(tmpdir(), "no-leadsroot-put-"));
    mkdirSync(path.join(leadsRoot, "planner"), { recursive: true });
  });
  afterEach(() => {
    rmSync(leadsRoot, { recursive: true, force: true });
  });

  // @covers FR-01.71
  it("its allowlist is exactly the five shared organisation documents, none of them an assistant's file", () => {
    expect(ORG_ALLOWLIST_LITERALS.map((l) => l.path).sort()).toEqual(["AGENTS.md", "conventions.md", "decision_log.md", "decisions-proposed.md", "principal.md", "sharedprofile.md"]);
  });

  // @covers FR-01.71
  it("refuses an assistant's learnings and Leadwright's own files, and leaves their bytes alone", async () => {
    const files: Record<string, string> = {
      "planner/learnings.md": "- 2026-11-01: a thing → task-1\n",
      "planner/notes/extra.md": "notes\n",
      "planner/SKILL.md": "skill\n",
      "planner/charter.md": "charter\n",
      "leadwright.json": "{}\n",
      "org-chart.json": "{}\n",
      "daemon-config.json": "{}\n",
    };
    mkdirSync(path.join(leadsRoot, "planner", "notes"), { recursive: true });
    for (const [rel, text] of Object.entries(files)) writeFileSync(path.join(leadsRoot, rel), text, "utf8");
    for (const rel of Object.keys(files)) {
      // The REAL fingerprint: a wrong If-Match would also answer 409 and hide a lifted refusal (doubt review).
      const ifMatch = `"${fileFingerprint(readFileSync(path.join(leadsRoot, rel)))}"`;
      const result = await orgFileWriteCore({ leadsRoot }, { relpath: rel, contentLengthHeader: undefined, body: "overwritten", ifMatch });
      const refusedBy = rel.endsWith("charter.md") || rel.endsWith(".json") ? "moved_to_leadwright_json" : "not_allowlisted";
      expect(result, rel).toMatchObject({ body: { error: refusedBy } });
      expect(readFileSync(path.join(leadsRoot, rel), "utf8"), rel).toBe(files[rel]);
    }
    const learnings = await orgFileWriteCore({ leadsRoot }, { relpath: "planner/learnings.md", contentLengthHeader: undefined, body: "x", ifMatch: '"x"' });
    expect(learnings).toMatchObject({ status: 403, body: { error: "not_allowlisted" } });
  });
});
