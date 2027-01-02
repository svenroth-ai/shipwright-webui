import { isSwDraft } from "../../core/sw-draft.js";
/*
 * external/tasks/patch.ts — PATCH /api/external/tasks/:id.
 *
 * Clear-vs-omit contract: a key PRESENT in the body is an update; an
 * OMITTED key is untouched; `""` / `null` clears a scalar/enum; `[]`
 * clears an array.
 *
 * Lifecycle gate (fail fast, before per-field validation): the five
 * launch-shaping fields (description / phase / priority / complexityHint /
 * autonomy) freeze once the task has started — see
 * `core/task-editability.ts`. Unlike the other four, `autonomy` has no
 * clear-to-empty state — it is always `guided` | `autonomous`.
 *
 * CLAUDE.md rule 6 — concurrent writers serialized by `proper-lockfile`;
 * on lock contention → 409 `sdk-sessions.json is locked, retry`.
 */

import type { Hono, MiddlewareHandler } from "hono";

import { isFieldEditable } from "../../core/task-editability.js";
import {
  SdkSessionsStore,
  type ExternalTask,
} from "../../core/sdk-sessions-store.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import {
  normalizeDescription,
  normalizePoFeedback,
  normalizeTitle,
  validateProjectIdOrError,
  withLiveSession,
} from "../_shared/helpers.js";
import { validatePhaseForProject } from "./_phase-helpers.js";
import { assignmentGuard, assignmentTarget, assignableDraft, newAssignmentId } from "./assistant-assignment.js";
import { patchBoardFields } from "./_patch-board-fields.js";
import { isTaskStateId } from "../../core/task-states.js";
import { chatClientChanged, chatSessionRefusal } from "../../chat/chat-registry.js";

const PATCHABLE = [
  "title",
  "projectId",
  "description",
  "phase",
  "priority",
  "complexityHint",
  "domain",
  "tags",
  "blockedBy",
  "taskStateId",
  "autonomy",
  "runtime",
  "poFeedback",
];

export function registerTasksPatch(
  app: Hono,
  deps: {
    store: SdkSessionsStore;
    leadsRoot?: string;
    operatorGuard?: MiddlewareHandler;
    ptyManager: { get(taskId: string): unknown };
    getKnownProjectIds?: () => Set<string>;
    getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  },
): void {
  const { store, ptyManager, getKnownProjectIds, getProjectById } = deps;

  app.patch("/api/external/tasks/:id", assignmentGuard(deps.operatorGuard), async (c) => {
    const rawBody = await c.req.json().catch(() => ({}));
    const body: Record<string, unknown> =
      rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
        ? (rawBody as Record<string, unknown>)
        : {};
    const task = body.assignAssistant===true?(await store.refreshRowFromDisk(c.req.param("id"))):store.get(c.req.param("id"));
    if (!task) return c.json({ error: "Task not found" }, 404);

    const present = PATCHABLE.filter((f) => f in body);
    if (present.length === 0) {
      return c.json({ error: "at_least_one_field_required" }, 400);
    }

    // Lifecycle gate.
    const frozenViolations = present.filter((f) => !isFieldEditable(f, task));
    if (frozenViolations.length > 0) {
      return c.json(
        {
          error: "field_not_editable",
          fields: frozenViolations,
          detail:
            "These fields are frozen once the task has started: " +
            `${frozenViolations.join(", ")}.`,
        },
        409,
      );
    }

    // A live chat runs the client the row names: changing it underneath would leave Codex on a "claude" row.
    if ("runtime" in body && body.runtime !== (task.runtime ?? "claude") && chatSessionRefusal(task.taskId)) {
      return c.json({ error: "chat_session_running", detail: "This task's chat is running, so its runtime cannot change now. Switch the task to the terminal view to end the chat, then change it." }, 409);
    }

    const patch: Partial<ExternalTask> = {};

    if ("title" in body) {
      const r = normalizeTitle(body.title);
      if (!r.ok) return c.json({ error: r.error }, 400);
      patch.title = r.value;
    }

    if ("projectId" in body) {
      if (typeof body.projectId !== "string" || body.projectId.trim() === "") {
        return c.json({ error: "projectId cannot be empty" }, 400);
      }
      const candidate = body.projectId.trim();
      const validation = validateProjectIdOrError(candidate, getKnownProjectIds);
      if (validation) return c.json(validation, 400);
      patch.projectId = candidate;
    }

    if ("description" in body) {
      const r = normalizeDescription(body.description);
      if (!r.ok) {
        return c.json({ error: "invalid_description", detail: r.error }, 400);
      }
      patch.description = r.value;
    }

    if ("phase" in body) {
      const raw = body.phase;
      if (raw === "" || raw === null) {
        patch.phase = undefined;
        patch.phaseLabel = undefined;
      } else if (typeof raw === "string" && raw.trim()) {
        const phaseResult = validatePhaseForProject(
          raw.trim(),
          patch.projectId ?? task.projectId,
          getProjectById,
        );
        if ("error" in phaseResult) {
          return c.json(phaseResult.error, 400);
        }
        patch.phase = phaseResult.phase;
        patch.phaseLabel = phaseResult.phaseLabel;
      } else {
        return c.json(
          { error: "invalid_phase", detail: "phase must be a string or empty" },
          400,
        );
      }
    }

    const refused = patchBoardFields(body, task, patch, getProjectById);
    if (refused) return c.json(refused, 400);

    if ("taskStateId" in body) {
      const ts = body.taskStateId;
      if (ts === "" || ts === null) {
        patch.taskStateId = undefined;
      } else if (isTaskStateId(ts) && !ts.startsWith("builtin-")) {
        patch.taskStateId = ts;
      } else {
        return c.json(
          { error: "invalid_task_state", detail: "taskStateId must be a state id or empty" },
          400,
        );
      }
    }

    if ("autonomy" in body) {
      const a = body.autonomy;
      if (a === "guided" || a === "autonomous") {
        patch.autonomy = a;
      } else {
        return c.json(
          {
            error: "invalid_autonomy",
            detail: "autonomy must be guided or autonomous",
          },
          400,
        );
      }
    }

    // Codex Light §3.5 — EditTaskModal's RuntimeToggle. External-review
    // finding: this route parsed every other patchable field but dropped
    // `runtime` on the floor entirely (not even in PATCHABLE), so a
    // pre-start task flipped to Codex in the modal silently stayed on
    // Claude server-side. FROZEN_WHEN_STARTED already covers "runtime" in
    // task-editability.ts, so the lifecycle gate above already enforces
    // the post-start freeze — this only needed the field wired through.
    if ("runtime" in body) {
      const rt = body.runtime;
      if (rt === "claude" || rt === "codex") {
        patch.runtime = rt;
      } else {
        return c.json(
          { error: "invalid_runtime", detail: "runtime must be claude or codex" },
          400,
        );
      }
    }

    if ("poFeedback" in body) {
      const r = normalizePoFeedback(body.poFeedback);
      if (!r.ok) {
        return c.json({ error: "invalid_po_feedback", detail: r.error }, 400);
      }
      patch.poFeedback = r.value;
    }

    const explicit=body.assignAssistant===true;
    const changesDomain=Object.hasOwn(patch,"domain")&&patch.domain!==task.domain;
    if(explicit&&(!Object.hasOwn(patch,"domain")||!assignmentTarget(deps.leadsRoot,patch.domain)||!assignableDraft(task)||patch.runtime==="codex"||isSwDraft(task,getProjectById?.(patch.projectId??task.projectId))))
      return c.json({error:"invalid_assistant_assignment",detail:"Choose an available assistant for an unstarted Claude Board task."},409);
    if(changesDomain||explicit&&!task.assistantAssignmentId)patch.assistantAssignmentId=explicit?newAssignmentId():undefined;
    const assignmentChange=changesDomain||explicit&&!task.assistantAssignmentId||patch.runtime==="codex"&&!!task.assistantAssignmentId;
    if(patch.runtime==="codex")patch.assistantAssignmentId=undefined;
    const expected={domain:task.domain,assignment:task.assistantAssignmentId};
    let assignmentBefore:Partial<ExternalTask>|undefined;
    try {
      if(assignmentChange){
        await store.persist(sessions=>{
          const current=sessions.get(task.taskId);
          if(!current||current.domain!==expected.domain||current.assistantAssignmentId!==expected.assignment||explicit&&(!assignableDraft(current)||!assignmentTarget(deps.leadsRoot,patch.domain)))throw Object.assign(new Error("Assignment changed"),{code:"ASSIGNMENT_CHANGED"});
          assignmentBefore=Object.fromEntries(Object.keys(patch).map(key=>[key,current[key as keyof ExternalTask]])) as Partial<ExternalTask>;
          Object.assign(current,patch);
        });
      }else{store.patch(task.taskId,patch);await store.persist();}
    } catch (err) {
      const current=store.get(task.taskId);
      if(assignmentBefore&&current&&Object.keys(patch).every(key=>current[key as keyof ExternalTask]===patch[key as keyof ExternalTask]))Object.assign(current,assignmentBefore);
      if((err as NodeJS.ErrnoException)?.code==="ASSIGNMENT_CHANGED")return c.json({error:"assignment_changed",detail:"The task changed. Reopen it before assigning an assistant."},409);
      if ((err as NodeJS.ErrnoException)?.code === "ELOCKED") {
        return c.json({ error: "sdk-sessions.json is locked, retry" }, 409);
      }
      throw err;
    }
    if (patch.runtime) chatClientChanged(task.taskId); // an open page may hold a chat of the old client
    return c.json({
      task: withLiveSession(store.get(task.taskId), ptyManager),
    });
  });
}
