import { assistantPath } from "../../core/leadwright-home-paths.js";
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
 * `<id>/learnings.md`), never a client-supplied string, and there is no
 * guessed default location (WU 14C): the caller passes the assistant's own
 * `learnings_path`, which is relative to the assistant's folder
 * `<leadsRoot>/<id>/` (Leadwright's `assistantLearningsRelPath`). The path
 * must be a relative `.md` path (Leadwright refuses any other, so does this
 * read: `daemon/leadwright-cli-learnings-target.ts` at origin/main 0acb422),
 * and both `pathGuard` and `realPathGuard` confine it to that folder, so a
 * junction inside it cannot reach another assistant's file. `realPathGuard`
 * (which needs the target to already exist — see its own docstring) is
 * applied AFTER the open, unlike `file-read.ts`'s ordering, precisely so a
 * genuinely-missing file 404s instead of realpathSync's ENOENT reporting as
 * `path_traversal` first.
 */

import { closeSync, constants as fsConstants, fstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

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

/**
 * Pure core — reads the assistant's learnings file: `learningsPath` (its
 * leadwright.json `learnings_path`, relative to `<leadsRoot>/<leadId>/`).
 */
export function leadLearningsReadCore(
  deps: LeadDocReadDeps,
  leadId: string | undefined,
  learningsPath: string,
): LeadDocReadResult {
  const { leadsRoot } = deps;
  const open = deps.openSync ?? openSync;

  if (!leadId || !LEAD_ID_RE.test(leadId)) {
    return { status: 400, kind: "json", body: { error: "invalid_lead_id" } };
  }
  const relpath = learningsPath;
  const root = assistantPath(leadsRoot, leadId);
  if (isAbsolute(relpath) || /^[a-zA-Z]:/.test(relpath)) {
    return { status: 400, kind: "json", body: { error: "path_traversal", detail: "learnings_path must be relative to the assistant's folder" } };
  }
  if (!relpath.toLowerCase().endsWith(".md")) {
    return { status: 400, kind: "json", body: { error: "learnings_path_not_markdown" } };
  }

  const guard = pathGuard(root, relpath);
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
    const realGuard = realPathGuard(root, guard.absolute);
    if (!realGuard.ok) {
      return { status: 403, kind: "json", body: { error: "symlink_forbidden", detail: realGuard.reason } };
    }
    // The assistant's own folder may itself be a junction to somewhere else: then the file and its root resolve together
    // outside the leads root and the check above passes. The leads root is the outer trust root (code review, WU 14C).
    const outerGuard = realPathGuard(leadsRoot, guard.absolute);
    if (!outerGuard.ok) {
      return { status: 403, kind: "json", body: { error: "symlink_forbidden", detail: outerGuard.reason } };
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
