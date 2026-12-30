/*
 * The board fields of PATCH /api/external/tasks/:id (priority, complexity hint,
 * domain, tags, blocked-by). Writes what the body names into `patch`; returns
 * the 400 body of the first field that does not fit.
 */
import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { swBoardRefusalFor } from "../../core/sw-draft.js";
import { normalizeStringArray, type ExternalRouteProjectView } from "../_shared/helpers.js";

export function patchBoardFields(
  body: Record<string, unknown>,
  task: ExternalTask,
  patch: Partial<ExternalTask>,
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined,
): { error: string; detail: string } | null {
  if ("priority" in body) {
    const p = body.priority;
    if (p === "" || p === null) {
      patch.priority = undefined;
    } else if (p === "P0" || p === "P1" || p === "P2" || p === "P3") {
      patch.priority = p;
    } else {
      return { error: "invalid_priority", detail: "priority must be P0–P3 or empty" };
    }
  }

  if ("complexityHint" in body) {
    const ch = body.complexityHint;
    if (ch === "" || ch === null) {
      patch.complexityHint = undefined;
    } else if (ch === "small" || ch === "medium" || ch === "large") {
      patch.complexityHint = ch;
    } else {
      return { error: "invalid_complexity_hint", detail: "complexityHint must be small | medium | large or empty" };
    }
  }

  if ("domain" in body) {
    const d = body.domain;
    if (d === "" || d === null) {
      patch.domain = undefined;
    } else if (typeof d === "string") {
      const trimmed = d.trim();
      patch.domain = trimmed.length > 0 ? trimmed : undefined;
    } else {
      return { error: "invalid_domain", detail: "domain must be a string" };
    }
  }

  const tooLarge = swBoardRefusalFor(getProjectById?.(patch.projectId ?? task.projectId), body);
  if (tooLarge) return { error: tooLarge, detail: tooLarge };

  if ("tags" in body) {
    if (!Array.isArray(body.tags)) {
      return { error: "invalid_tags", detail: "tags must be an array of strings" };
    }
    patch.tags = normalizeStringArray(body.tags);
  }

  if ("blockedBy" in body) {
    if (!Array.isArray(body.blockedBy)) {
      return { error: "invalid_blocked_by", detail: "blockedBy must be an array of strings" };
    }
    // Dedup + drop empties + drop self-reference (external review #7).
    patch.blockedBy = normalizeStringArray(body.blockedBy).filter(
      (id) => id !== task.taskId,
    );
  }
  return null;
}
