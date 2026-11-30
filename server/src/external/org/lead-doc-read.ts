/*
 * external/org/lead-doc-read.ts — GET-only read for a lead's `learnings.md`.
 *
 * Deliberately NOT part of `_helpers.ts`'s six-target allowlist — that
 * allowlist's own docstring calls it a fixed, shared contract with the
 * secret-gated family (`external/org/routes.ts`), and widening it would
 * change what BOTH families accept. `learnings.md` is a read this iterate's
 * new plain `/api/org/*` surface needs (Docs block, AC-2) that the gated
 * family never exposed and doesn't need to; this module — and the sibling
 * `audit-log.ts` for `audit.jsonl` — exist to add it additively, without
 * touching that stable contract.
 *
 * `leadId` is validated against `LEAD_ID_RE` (same validator every other
 * org route shares — never a second one). The file is the assistant's own
 * `learnings_path` from leadwright.json (assistant-sessions WU B2: Leadwright
 * resolves it relative to the leads root and does not pin it to
 * `<id>/learnings.md`), never a client-supplied string; without one the
 * default `<leadId>/learnings.md` is read. The path must be a relative `.md`
 * path, and `pathGuard` keeps it inside the leads root; `realPathGuard` (which needs the target to
 * already exist — see its own docstring) is applied AFTER the open, unlike
 * `file-read.ts`'s ordering, precisely so a genuinely-missing file 404s
 * instead of realpathSync's ENOENT reporting as `path_traversal` first.
 */

import { closeSync, constants as fsConstants, fstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { pathGuard, realPathGuard } from "../../core/path-guard.js";
import { LEAD_ID_RE } from "./_helpers.js";
import { fileFingerprint } from "../file/_helpers.js";

export type LeadDocReadResult =
  | { status: 200; kind: "file"; body: Buffer; headers: Record<string, string> }
  | { status: 400 | 403 | 404 | 500; kind: "json"; body: { error: string; detail?: string } };

export interface LeadDocReadDeps {
  leadsRoot: string;
  openSync?: typeof openSync;
}

const LEARNINGS_FILENAME = "learnings.md";

/**
 * Pure core — reads the assistant's learnings file: `learningsPath` (its
 * leadwright.json `learnings_path`, relative to the leads root) when given,
 * else `<leadsRoot>/<leadId>/learnings.md`.
 */
export function leadLearningsReadCore(
  deps: LeadDocReadDeps,
  leadId: string | undefined,
  learningsPath?: string,
): LeadDocReadResult {
  const { leadsRoot } = deps;
  const open = deps.openSync ?? openSync;

  if (!leadId || !LEAD_ID_RE.test(leadId)) {
    return { status: 400, kind: "json", body: { error: "invalid_lead_id" } };
  }
  const relpath = learningsPath ?? join(leadId, LEARNINGS_FILENAME);
  if (isAbsolute(relpath) || /^[a-zA-Z]:/.test(relpath)) {
    return { status: 400, kind: "json", body: { error: "path_traversal", detail: "learnings_path must be relative to the leads folder" } };
  }
  if (!relpath.toLowerCase().endsWith(".md")) {
    return { status: 400, kind: "json", body: { error: "learnings_path_not_markdown" } };
  }

  const guard = pathGuard(leadsRoot, relpath);
  if (!guard.ok) {
    return { status: 400, kind: "json", body: { error: "path_traversal", detail: guard.reason } };
  }

  let fd: number;
  try {
    fd = open(guard.absolute, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return { status: 404, kind: "json", body: { error: "not_found" } };
    }
    if (code === "ELOOP") {
      return { status: 403, kind: "json", body: { error: "symlink_forbidden" } };
    }
    return { status: 500, kind: "json", body: { error: "file_stat_failed", detail: String(err).slice(0, 200) } };
  }

  try {
    if (!fstatSync(fd).isFile()) {
      return { status: 400, kind: "json", body: { error: "not_a_file" } };
    }
    // Existence is now confirmed (the open above succeeded) — realPathGuard's
    // own contract requires exactly this ordering.
    const realGuard = realPathGuard(leadsRoot, guard.absolute);
    if (!realGuard.ok) {
      return { status: 403, kind: "json", body: { error: "symlink_forbidden", detail: realGuard.reason } };
    }
    const body = readFileSync(fd);
    return {
      status: 200,
      kind: "file",
      body,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        ETag: `"${fileFingerprint(body)}"`,
        "Cache-Control": "private, max-age=0, must-revalidate",
      },
    };
  } catch (err) {
    return { status: 500, kind: "json", body: { error: "file_read_failed", detail: String(err).slice(0, 200) } };
  } finally {
    closeSync(fd);
  }
}
