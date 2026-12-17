/*
 * external/tree/routes.ts — GET /api/external/projects/:projectId/tree.
 *
 * Returns one level of directory entries for SmartViewer / FolderTree.
 * `ignored: true` is advisory per plan § 7 O6 — the client decides
 * whether to show or hide.
 *
 * FR-01.19: a REMOTE request (core/request-locality.ts: not a direct loopback
 * connection) does not get gitignored entries by default; `?includeIgnored=1`
 * is the explicit way to ask for them. A local request is unchanged. This
 * governs DISCOVERY only: GET /file and /files/exist still serve a path the
 * caller already knows (see architecture.md, FR-01.19 note).
 *
 * CLAUDE.md rule 10 / ADR-044: path-guard via realpath + path.relative
 * (not startsWith — symlinks/unicode/Windows junctions defeat prefix
 * checks). The `.gitignore` directory-form negation regression
 * (commit 5c7f539) is locked here too — entries that are directories
 * are tested with a trailing slash so `!/.shipwright/agent_docs/`
 * re-includes them.
 */

import { Hono } from "hono";
import { readdir } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { relative } from "node:path";

import { pathGuard, realPathGuard } from "../../core/path-guard.js";
import { loadIgnore } from "../../core/gitignore-cache.js";
import { isRemoteRequest } from "../../core/request-locality.js";
import { ignoredBelowRoot, nestedIgnoreMatcher } from "../../core/nested-ignore.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";

export interface TreeRouterDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
}

/** `.env`, `.env.local`, `.env.production` ... but not the committed templates. */
function isSecretLikeName(e: { name: string; kind: "file" | "dir" }): boolean {
  return e.kind === "file" && /^\.env(\..+)?$/.test(e.name) && !/\.(example|sample|template|dist)$/.test(e.name);
}

export function createTreeRouter(deps: TreeRouterDeps): Hono {
  const app = new Hono();
  const { getProjectById } = deps;

  app.get("/api/external/projects/:projectId/tree", async (c) => {
    const projectId = c.req.param("projectId");
    const project = getProjectById?.(projectId);
    if (!project) {
      return c.json({ error: "project_not_found", projectId }, 404);
    }
    if (!project.path) {
      return c.json({ error: "project_path_unavailable", projectId }, 400);
    }

    const relpath = c.req.query("path") ?? "";
    const guard = pathGuard(project.path, relpath);
    if (!guard.ok) {
      // Normalize guard reasons to a single client-facing error code for
      // consistency: both "absolute_input" and "drive_change" surface as
      // "path_traversal" — the UI doesn't distinguish and we avoid leaking
      // internal-guard semantics. The `detail` field preserves the precise
      // reason for server logs.
      const err = guard.reason === "traversal" ? "path_traversal" : guard.reason;
      return c.json({ error: err, detail: guard.reason }, 400);
    }

    const ig = loadIgnore(project.path);
    // FR-01.19: ignored entries are withheld from a remote caller unless it asks.
    const remote = isRemoteRequest(c);
    const withholdIgnored = remote && c.req.query("includeIgnored") !== "1";

    // Build the subpath prefix relative to project.path for ignore lookups.
    // If the caller requested "src", an entry "index.ts" should be tested
    // against "src/index.ts" so that a .gitignore rule like "src/index.ts"
    // matches. We always use POSIX separators for ignore() — the `ignore`
    // package documents that.
    // The LEXICAL prefix comes from the guarded absolute path, not the raw
    // query (`./x`, `a/../x` and a trailing slash name the same directory) and
    // is what the ignore FLAGS use, so a local caller's flags are unchanged.
    // The REAL prefix is the on-disk spelling (win32 `secrets.` / `SECRE~1`,
    // a symlinked folder's target); a remote caller is checked against both.
    const posixRel = (root: string, abs: string): string => relative(root, abs).replace(/\\/g, "/").replace(/\/+$/, "");
    const lexPrefix = posixRel(project.path, guard.absolute);
    const realPrefix = (() => {
      try {
        return posixRel(realpathSync.native(project.path), realpathSync.native(guard.absolute));
      } catch {
        return lexPrefix; // readdir below reports a missing directory
      }
    })();
    const prefixes = realPrefix === lexPrefix ? [lexPrefix] : [lexPrefix, realPrefix];
    const subPrefix = lexPrefix;

    let entries;
    try {
      entries = await readdir(guard.absolute, { withFileTypes: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") {
        return c.json({ error: "not_found", path: relpath }, 404);
      }
      if (code === "ENOTDIR") {
        return c.json({ error: "not_a_directory", path: relpath }, 400);
      }
      return c.json(
        { error: "tree_read_failed", detail: String(err).slice(0, 200) },
        500,
      );
    }

    // Symlink-escape check — only when the caller requested a subdirectory
    // (the project root itself is trusted; it's where the user pointed us).
    // For any non-empty relpath we realpath + re-verify. A symlinked-dir
    // escape attempt lands here, NOT in pathGuard (which is string-only).
    if (relpath.length > 0 && relpath !== ".") {
      const realGuard = realPathGuard(project.path, guard.absolute);
      if (!realGuard.ok) {
        return c.json(
          { error: "path_traversal", detail: realGuard.reason },
          400,
        );
      }
    }

    // Listing the CHILDREN of an ignored directory would reveal the same names.
    if (withholdIgnored && prefixes.some((p) => p !== "" && (ig.ignores(`${p}/`) || ignoredBelowRoot(project.path!, p, true)))) {
      return c.json({ entries: [], ignoredOmitted: true, ignoredDefault: true });
    }

    // A remote caller's flags also cover what a nested .gitignore or
    // .git/info/exclude ignores (core/nested-ignore.ts) and environment files
    // that no ignore file covers, in both response modes, so switching the
    // client toggle off hides them again. A local caller's flags are unchanged.
    const nestedFor = remote
      ? prefixes.map((p) => ({ p, match: nestedIgnoreMatcher(project.path!, p ? p.split("/") : []) }))
      : [];
    const all = entries.map((d) => {
      const kind: "file" | "dir" = d.isDirectory() ? "dir" : "file";
      // `ignore` requires a relative path. Trailing slash signals "directory"
      // and is load-bearing for negation patterns like `!/.shipwright/agent_docs/`
      // — testing the bare form would silently match the broader `/.shipwright/*`
      // rule and defeat the re-include.
      const testFor = (p: string): string => {
        const rel = p ? `${p}/${d.name}` : d.name;
        return kind === "dir" ? `${rel}/` : rel;
      };
      let ignored = ig.ignores(testFor(subPrefix));
      if (remote && !ignored) {
        ignored =
          isSecretLikeName({ name: d.name, kind }) ||
          prefixes.some((p) => ig.ignores(testFor(p))) ||
          nestedFor.some(({ p, match }) => match([...(p ? p.split("/") : []), d.name], kind === "dir"));
      }
      return { name: d.name, kind, ignored };
    });
    const out = withholdIgnored ? all.filter((e) => !e.ignored) : all;

    // Stable sort — dirs first, then alpha. Keeps the UI deterministic.
    out.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    // ignoredDefault: the remote default applied (the client's toggle starts off);
    // ignoredOmitted: and something was actually left out.
    return c.json(
      withholdIgnored
        ? { entries: out, ignoredDefault: true, ...(out.length < all.length ? { ignoredOmitted: true } : {}) }
        : { entries: out },
    );
  });

  return app;
}
