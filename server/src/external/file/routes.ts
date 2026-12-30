/*
 * external/file/routes.ts — GET /api/external/projects/:projectId/file.
 *
 * Byte-streams a project-local file with:
 *   - X-Content-Type-Options: nosniff
 *   - Explicit Content-Type per extension (never inferred)
 *   - Content-Disposition: inline; filename="<sanitized>"
 *   - CSP default-src 'none' (defense-in-depth for SVG)
 *
 * Status codes per _c2_api_baseline.json:
 *   400 on traversal / absolute input / not-a-file
 *   404 on missing project / missing file
 *   413 if > 5 MB
 *   415 if extension not in the text/markdown/image allowlist
 *   500 on file_read_failed / file_stat_failed
 *
 * CLAUDE.md rule 10 / ADR-044: null-byte input hard-rejected via the
 * path-guard; realpath escape via symlink → 400 path_traversal.
 */

import { Hono } from "hono";
import { readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, basename } from "node:path";

import { pathGuard, realPathGuard } from "../../core/path-guard.js";
import { shipwrightVersionOf } from "../../core/shipwright-version.js";
import { getSharedSwDocuments, swDocId, swDocumentArgs, type SwDocuments } from "../../core/sw-documents.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import {
  FILE_MAX_BYTES,
  MIME_BY_EXTENSION,
  fileFingerprint,
  sanitizeContentDispositionFilename,
} from "./_helpers.js";
import { registerMarkdownWrite } from "./write.js";

export interface FileRouterDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  swDocuments?: SwDocuments;
}

export function createFileRouter(deps: FileRouterDeps): Hono {
  const app = new Hono();
  const { getProjectById } = deps;

  app.get("/api/external/projects/:projectId/file", async (c) => {
    const projectId = c.req.param("projectId");
    const project = getProjectById?.(projectId);
    if (!project) {
      return c.json({ error: "project_not_found", projectId }, 404);
    }
    if (!project.path) {
      return c.json({ error: "project_path_unavailable", projectId }, 400);
    }

    const relpath = c.req.query("path");
    if (!relpath || relpath.length === 0) {
      return c.json({ error: "path_required" }, 400);
    }
    // A 2.0 project's Ship's Log rows name a catalogue ID, not a file (FR-01.60).
    const documentId = shipwrightVersionOf(project.settings) === "2.0" ? swDocId(relpath) : null;
    if (documentId !== null) {
      let text: string | null;
      try {
        const documents = deps.swDocuments ?? getSharedSwDocuments();
        text = await documents.text(project.path, documentId);
        if (text !== null) {
          const args = swDocumentArgs(documentId);
          // A recorded failure is not repeated: the outcome of a run that ends now is the answer. A viewer
          // that waited for a run (`after=refresh`) is answered from that one.
          if (documents.failure(project.path, args) !== null && c.req.query("after") !== "refresh") {
            text = await documents.again(project.path, documentId);
          }
          // While a run goes on the viewer asks again; a failed one says why instead of the older text.
          if (documents.running(project.path, args)) c.header("X-Sw-Refreshing", "1");
          else {
            const failed = documents.failure(project.path, args);
            if (failed !== null) return c.json({ error: failed }, 502);
          }
        }
      } catch (err) {
        return c.json({ error: (err as Error).message }, 502);
      }
      if (text === null) return c.json({ error: "not_found", path: relpath }, 404);
      c.header("Content-Type", "text/plain; charset=utf-8");
      c.header("X-Content-Type-Options", "nosniff");
      c.header("Cache-Control", "no-store");
      return c.body(text);
    }
    const guard = pathGuard(project.path, relpath);
    if (!guard.ok) {
      const err = guard.reason === "traversal" ? "path_traversal" : guard.reason;
      return c.json({ error: err, detail: guard.reason }, 400);
    }

    let st;
    try {
      st = await stat(guard.absolute);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") {
        return c.json({ error: "not_found", path: relpath }, 404);
      }
      return c.json(
        { error: "file_stat_failed", detail: String(err).slice(0, 200) },
        500,
      );
    }

    if (!st.isFile()) {
      return c.json({ error: "not_a_file", path: relpath }, 400);
    }

    // Symlink-escape defense. The stat above already succeeded, so the
    // target exists — realpath will verify it's still under project root.
    // If the file is a symlink whose target is outside the root, reject.
    const realGuard = realPathGuard(project.path, guard.absolute);
    if (!realGuard.ok) {
      return c.json(
        { error: "path_traversal", detail: realGuard.reason },
        400,
      );
    }

    if (st.size > FILE_MAX_BYTES) {
      return c.json(
        { error: "file_too_large", maxBytes: FILE_MAX_BYTES, size: st.size },
        413,
      );
    }

    const rawExt = extname(guard.absolute).toLowerCase().slice(1);
    const mime = MIME_BY_EXTENSION[rawExt];
    if (!mime) {
      return c.json(
        {
          error: "binary_not_previewable",
          mime: `application/octet-stream`,
          extension: rawExt || null,
        },
        415,
      );
    }

    const filename = sanitizeContentDispositionFilename(basename(guard.absolute));

    // Read the full file into memory. This is safe because the 5 MB cap is
    // already enforced above. We avoid streaming to dodge a race in test
    // teardown (file disappearing before drain) AND to make
    // Content-Length + body atomic.
    let body: Buffer;
    try {
      body = readFileSync(guard.absolute);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") {
        return c.json({ error: "not_found", path: relpath }, 404);
      }
      return c.json(
        { error: "file_read_failed", detail: String(err).slice(0, 200) },
        500,
      );
    }

    // Set security headers BEFORE sending body.
    c.header("Content-Type", mime);
    c.header("X-Content-Type-Options", "nosniff");
    // Strong content-hash ETag — the optimistic-concurrency token for the
    // SmartViewer markdown editor's PUT (If-Match). NOT used for HTTP cache
    // validation: this route ignores conditional If-None-Match requests.
    c.header("ETag", `"${fileFingerprint(body)}"`);
    c.header("Content-Disposition", `inline; filename="${filename}"`);
    c.header("Content-Length", String(body.length));
    c.header("Cache-Control", "private, max-age=0, must-revalidate");
    // Defense-in-depth for SVG (CAN embed <script>): when an SVG is loaded
    // via <iframe>, browsers WILL execute inline script. CSP blocks that
    // in every viewer. For non-SVG responses the CSP is harmless.
    // `default-src 'none'` also prevents sub-resource loads (the
    // SmartViewer image renderer uses <img src>, which is unaffected).
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );

    // Return the raw bytes. Hono wraps a Uint8Array into the Response body
    // as-is; Content-Type is NOT mutated (we set it above).
    return c.body(new Uint8Array(body));
  });

  // PUT /file — the markdown write surface (FR-01.34). Shares the same
  // path-guard + project-scope posture as the GET handler above.
  registerMarkdownWrite(app, { getProjectById });

  return app;
}
