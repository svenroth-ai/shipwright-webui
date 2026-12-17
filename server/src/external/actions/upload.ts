/*
 * external/actions/upload.ts — POST /api/projects/:id/actions-upload.
 *
 * Replaces `<project.path>/.shipwright-webui/actions.json` with a JSON body validated
 * against the actions schema. Iterate iterate-20260430-actions-upload-ui
 * (FR-01.27).
 *
 * Validation pipeline (rejects with 4xx on first failure):
 *   1. Project resolvable + has a filesystem path.
 *   2. Raw body ≤ ACTIONS_UPLOAD_MAX_BYTES.
 *   3. Body parses as JSON.
 *   4. schemaVersion present but not an integer in 1..ACTIONS_SCHEMA_VERSION
 *      is refused (400 unsupported_schema_version / invalid_schema_version).
 *   5. validateActionsSchema returns no errors.
 *
 * Atomic write: writeFileSync to a sibling tmp path, then renameSync.
 * Cache: clearActionsCacheForProject() so the next GET /actions reflects
 * the new file.
 *
 * CLAUDE.md DO-NOT regression guard #10: realPathGuard is mandatory on
 * the destination dir before any write.
 */

import type { Hono } from "hono";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  unlinkSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";

import { realPathGuard } from "../../core/path-guard.js";
import {
  clearActionsCacheForRecord,
  type ResolvedActions,
} from "../../core/project-actions-loader.js";
import {
  validateActionsSchema,
  type SchemaError,
} from "../../core/actions-schema-validator.js";
import { ACTIONS_SCHEMA_VERSION } from "../../core/contract-version.js";
import { projectDataDir, projectDataGuardRoot } from "../../core/project-data-dir.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import { ACTIONS_UPLOAD_MAX_BYTES, dryRunTemplate } from "./_helpers.js";

export function registerActionsUpload(
  app: Hono,
  deps: {
    getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  },
): void {
  const { getProjectById } = deps;

  app.post("/api/projects/:id/actions-upload", async (c) => {
    const id = c.req.param("id");
    const project = getProjectById?.(id);
    if (!project) {
      return c.json({ error: "project_not_found", projectId: id }, 404);
    }
    if (!project.path) {
      return c.json(
        { error: "project_path_unavailable", projectId: id },
        400,
      );
    }

    // Pre-buffer DoS guard — reject before reading the body when the
    // declared Content-Length already exceeds the cap.
    const declaredLength = Number(c.req.header("content-length") ?? "");
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > ACTIONS_UPLOAD_MAX_BYTES
    ) {
      return c.json(
        {
          error: "payload_too_large",
          maxBytes: ACTIONS_UPLOAD_MAX_BYTES,
          size: declaredLength,
        },
        413,
      );
    }

    const raw = await c.req.text();
    if (raw.length > ACTIONS_UPLOAD_MAX_BYTES) {
      return c.json(
        {
          error: "payload_too_large",
          maxBytes: ACTIONS_UPLOAD_MAX_BYTES,
          size: raw.length,
        },
        413,
      );
    }

    let parsed: ResolvedActions;
    try {
      parsed = JSON.parse(raw) as ResolvedActions;
    } catch (err) {
      return c.json(
        { error: "invalid_json", detail: String(err).slice(0, 200) },
        400,
      );
    }

    // Schema validation requires a structured object — guard against
    // null / array / scalar before the validator dereferences fields.
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return c.json(
        { error: "invalid_json", detail: "expected JSON object at top level" },
        400,
      );
    }

    // A file written for a NEWER format than this build understands is
    // refused, not stored (audit question `schema-version-upload`): storing it
    // would make the app read an actions file it cannot interpret. A write is a
    // deliberate act, so the read-side fail-soft does not apply: only a missing
    // version (legacy files) or an integer from 1 up to the known max is stored.
    const declared: unknown = parsed.schemaVersion;
    if (declared !== undefined && declared !== null) {
      const supported =
        typeof declared === "number" && Number.isInteger(declared) && declared >= 1 && declared <= ACTIONS_SCHEMA_VERSION;
      if (!supported) {
        const newer = typeof declared === "number" && Number.isInteger(declared) && declared > ACTIONS_SCHEMA_VERSION;
        return c.json(
          {
            error: newer ? "unsupported_schema_version" : "invalid_schema_version",
            declared,
            supportedMax: ACTIONS_SCHEMA_VERSION,
            message: newer
              ? `This actions file uses format version ${declared}, which is newer than the version ${ACTIONS_SCHEMA_VERSION} this app understands. Nothing was saved. Update the app or export the file for format version ${ACTIONS_SCHEMA_VERSION}.`
              : `schemaVersion must be a whole number from 1 to ${ACTIONS_SCHEMA_VERSION}. Nothing was saved.`,
          },
          400,
        );
      }
    }

    const errors: SchemaError[] = validateActionsSchema(parsed);
    if (errors.length > 0) {
      return c.json({ error: "schema_validation_failed", errors }, 400);
    }

    // Placeholder dry-run — same check the GET /actions route runs against
    // the loader output.
    const phaseIds = parsed.phases.map((p) => p.id);
    for (const action of parsed.actions) {
      if (!action.command_template) continue;
      // iterate-2026-06-14-actions-config-ux — pass slash_command so a custom
      // {task.initial_prompt} action dry-runs without throwing UnknownActionError
      // → 500 (FR-01.37 fixed get.ts but missed this upload path). try/catch
      // mirrors get.ts defense-in-depth: a crashing validator returns a typed
      // 500, never an unhandled throw.
      try {
        const errCandidate = dryRunTemplate(
          action.command_template,
          action.id,
          phaseIds,
          action.slash_command,
        );
        if (errCandidate) {
          return c.json(
            {
              error: "invalid_placeholder",
              placeholder: errCandidate.placeholder,
              actionId: errCandidate.actionId,
              template: errCandidate.template,
            },
            400,
          );
        }
      } catch {
        return c.json(
          { error: "template_validation_failed", actionId: action.id },
          500,
        );
      }
    }

    const dir = projectDataDir(project);
    const file = join(dir, "actions.json");
    const tmp = join(dir, `actions.json.tmp-${process.pid}-${Date.now()}`);
    try {
      mkdirSync(dir, { recursive: true });
      const guard = realPathGuard(projectDataGuardRoot(project), dir);
      if (!guard.ok) {
        return c.json(
          { error: "path_unsafe", reason: guard.reason, path: dir },
          400,
        );
      }
      writeFileSync(tmp, JSON.stringify(parsed, null, 2) + "\n", "utf-8");
      renameSync(tmp, file);
    } catch (err) {
      // Best-effort tmp cleanup — ignore if it is already gone.
      try {
        if (existsSync(tmp)) unlinkSync(tmp);
      } catch {
        /* swallow */
      }
      return c.json(
        {
          error: "upload_write_failed",
          detail: String(err).slice(0, 200),
          path: file,
        },
        500,
      );
    }

    clearActionsCacheForRecord(project);
    return c.json({ path: file, written: true });
  });
}
