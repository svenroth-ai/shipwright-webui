/*
 * Flow I — Folder-tree + file byte routes (O33).
 *
 *   1. GET /tree returns entries; scratch-ignored is flagged ignored.
 *   2. GET /file returns bytes WITH X-Content-Type-Options: nosniff +
 *      explicit Content-Type matching the extension.
 *   3. Path traversal attempts (relative `..`, absolute paths, drive
 *      changes) return 400.
 *   4. Unknown-project id → 404.
 *
 * Runs entirely via the request context — no browser needed for these
 * pure-HTTP assertions.
 */

import { cleanupProject, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { API_BASE } from "../helpers/env";
import { test, expect, type APIRequestContext } from "@playwright/test";

// A00 — was a pinned operator UUID; seeded via the real API in beforeEach.
let project: SeededProject;


const BASE = API_BASE;

async function getTree(request: APIRequestContext, relPath?: string) {
  const url = new URL(`${BASE}/api/external/projects/${project.projectId}/tree`);
  if (relPath !== undefined) url.searchParams.set("path", relPath);
  return await request.get(url.toString());
}

async function getFile(request: APIRequestContext, relPath: string) {
  const url = new URL(`${BASE}/api/external/projects/${project.projectId}/file`);
  url.searchParams.set("path", relPath);
  return await request.get(url.toString());
}

test.describe("Flow I — Tree + file routes", () => {
  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, {
      name: "70-i-tree-file-routes",
      adopted: true,
      // The tree + file routes need real files to list and read.
      files: {
        "README.md": "# UAT 1 Test Project\n\nSeeded by the E2E fixture.\n",
        "src/index.ts": "export const seeded = true;\n",
        // The webui's own data no longer lives in the repo (CLAUDE.md rule 33), so the
        // fixture brings its own ignored folder.
        ".gitignore": "scratch-ignored/\n",
        "scratch-ignored/note.txt": "x\n",
      },
    });
    await setActiveProject(page, project.projectId);
  });
  test.afterEach(async ({ request }) => {
    await cleanupProject(request, project);
  });

  // @covers FR-01.02
  test("GET /tree returns the UAT 1 root with scratch-ignored flagged ignored", async ({
    request,
  }) => {
    const resp = await getTree(request);
    expect(resp.ok()).toBeTruthy();
    const body = (await resp.json()) as {
      entries: Array<{ name: string; kind: "file" | "dir"; ignored: boolean }>;
    };
    expect(Array.isArray(body.entries)).toBe(true);
    const sw = body.entries.find((e) => e.name === "scratch-ignored");
    expect(sw, "tree must include scratch-ignored entry").toBeDefined();
    expect(sw?.ignored).toBe(true);
    expect(sw?.kind).toBe("dir");
  });

  // @covers FR-01.02 (FR-01.19: remote callers get no gitignored entries by default)
  test("a proxied (remote) caller gets no ignored entries unless it passes includeIgnored=1", async ({
    request,
  }) => {
    const url = new URL(`${BASE}/api/external/projects/${project.projectId}/tree`);
    const remote = { "X-Forwarded-For": "203.0.113.9" };
    const plain = (await (await request.get(url.toString(), { headers: remote })).json()) as {
      entries: Array<{ name: string; ignored: boolean }>;
      ignoredOmitted?: boolean;
    };
    expect(plain.ignoredOmitted).toBe(true);
    expect((plain as { ignoredDefault?: boolean }).ignoredDefault).toBe(true);
    expect(plain.entries.some((e) => e.ignored)).toBe(false);
    expect(plain.entries.some((e) => e.name === "scratch-ignored")).toBe(false);

    url.searchParams.set("includeIgnored", "1");
    const opted = (await (await request.get(url.toString(), { headers: remote })).json()) as {
      entries: Array<{ name: string; ignored: boolean }>;
    };
    expect(opted.entries.find((e) => e.name === "scratch-ignored")?.ignored).toBe(true);
  });

  test("GET /file returns bytes with X-Content-Type-Options: nosniff and explicit Content-Type", async ({
    request,
  }) => {
    const resp = await getFile(request, "README.md");
    expect(resp.ok(), `GET file must succeed — got ${resp.status()}`).toBeTruthy();

    // Hardened headers (O33).
    const nosniff = resp.headers()["x-content-type-options"];
    expect(nosniff, "X-Content-Type-Options: nosniff is required").toBe("nosniff");

    const ct = resp.headers()["content-type"] ?? "";
    expect.soft(ct.toLowerCase()).toMatch(/^text\/(markdown|plain)/);

    const text = await resp.text();
    expect(text).toContain("UAT 1 Test Project");
  });

  test("path traversal attempts return 400", async ({ request }) => {
    const attempts = [
      "../../../etc/passwd",
      "..\\..\\..\\windows\\system.ini",
      "/etc/passwd",
      "C:\\Windows\\System32\\drivers\\etc\\hosts",
    ];
    for (const attempt of attempts) {
      const resp = await getFile(request, attempt);
      expect.soft(
        resp.status(),
        `traversal payload "${attempt}" must be rejected (expected 400 — got ${resp.status()})`,
      ).toBe(400);
    }
  });

  test("tree path traversal (absolute + ..) returns 400", async ({ request }) => {
    const attempts = ["../", "../..", "/etc", "C:\\Windows"];
    for (const attempt of attempts) {
      const resp = await getTree(request, attempt);
      expect.soft(
        resp.status(),
        `tree traversal payload "${attempt}" must be rejected`,
      ).toBe(400);
    }
  });

  test("unknown project id → 404 on both endpoints", async ({ request }) => {
    const bogus = "00000000-0000-0000-0000-000000000000";
    const tree = await request.get(`${BASE}/api/external/projects/${bogus}/tree`);
    expect.soft(tree.status()).toBe(404);

    const file = await request.get(
      `${BASE}/api/external/projects/${bogus}/file?path=README.md`,
    );
    expect.soft(file.status()).toBe(404);
  });
});
