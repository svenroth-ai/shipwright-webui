/*
 * external/tasks/create.ts — POST /api/external/tasks.
 *
 * iterate-20260423-chat-livetest-2 AC-B + iterate-2026-05-14 lead-foundation
 * + iterate-2026-05-18-edit-task-dialog + multi-session-run-orchestrator-v2
 * — see inline comments for the contract for each optional field.
 */

import type { Context, Hono, MiddlewareHandler } from "hono";

import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { loadActionsForProjectRecord } from "../../core/project-actions-loader.js";
import { normalizeFsPath } from "../../core/normalize-fs-path.js";
import { readFixNowTriageId } from "../../core/task-triage-link.js";
import { DAEMON_TOKEN_HEADER, verifyDaemonToken, type DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import { doneWakeTasksToPrune, wakeAssistantOf } from "../../core/wake-task-retention.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import {
  normalizeDescription,
  normalizeTitle,
  readLeadCreateFields,
  validateProjectIdOrError,
  withLiveSession,
} from "../_shared/helpers.js";
import { resolvePhaseTaskCreateFields } from "./_phase-helpers.js";
import { assignmentGuard, assignmentTarget, newAssignmentId } from "./assistant-assignment.js";
import { gateCreate } from "./wake-create.js";
import { applySwDraftFields, swBoardRefusalFor } from "../../core/sw-draft.js";

export function registerTasksCreate(
  app: Hono,
  deps: {
    store: SdkSessionsStore;
    ptyManager: { get(taskId: string): unknown };
    getKnownProjectIds?: () => Set<string>;
    getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
    /** Wake-session WU 4: Leadwright's leads folder, the cwd of a wake task that names none. */
    leadsRoot?: string;
    operatorGuard?: MiddlewareHandler;
    /** Test seam: the daemon-token check (default: the real one, reading `daemon.token`). */
    verifyToken?: (presented: string) => DaemonTokenCheck;
  },
): void {
  const { store, ptyManager, getKnownProjectIds, getProjectById } = deps;
  const verifyToken = deps.verifyToken ?? ((presented: string) => verifyDaemonToken(presented));

  // A create with an idempotency key waits for the one before it: a retry must see the first create's saved row, or its
  // failure, never a row that is still being written (and then taken back out).
  let keyedCreates: Promise<unknown> = Promise.resolve();
  app.post("/api/external/tasks", assignmentGuard(deps.operatorGuard), async (c) => {
    const peek = await c.req.json().catch(() => ({}));
    if (typeof peek?.idempotencyKey !== "string") return createTask(c);
    const run = keyedCreates.then(() => createTask(c));
    keyedCreates = run.catch(() => undefined);
    return run;
  });

  const createTask = async (c: Context) => {
    const body = await c.req.json().catch(() => ({}));
    // Wake-session WU 4 (FR-01.78): a wake task only with the daemon token; the idempotency key of any kind.
    // Synchronous from here to `store.create`: two equal creates cannot both pass the key lookup.
    const gate = gateCreate(c.req.header(DAEMON_TOKEN_HEADER), body, { tasks: () => store.list(), verifyToken });
    if (gate.kind === "refuse") return c.json(gate.body, gate.status);
    if (gate.kind === "existing") return c.json({ task: withLiveSession(gate.task, ptyManager), reused: true });
    // D22/F27 — a PROVIDED (non-blank) title is validated with the same rule
    // PATCH applies (shared normalizeTitle: reject embedded newlines /
    // over-length) so an automated writer can't persist a title that later
    // 500s every Launch/Resume. An absent / whitespace-only title keeps the
    // "Untitled task" default affordance.
    let title = "Untitled task";
    if (typeof body.title === "string" && body.title.trim()) {
      const r = normalizeTitle(body.title);
      if (!r.ok) return c.json({ error: r.error }, 400);
      title = r.value;
    }
    // normalizeFsPath strips a paste-artifact surrounding quote pair (a
    // space-containing path copied from a shell context) before it reaches
    // core/launcher.ts, which would otherwise shell-escape the literal quotes
    // into a broken `cd ''\''…'\'''` prefix. Empty / quotes-only → resolved
    // from the project below (never the server's own process.cwd()).
    const rawCwd =
      typeof body.cwd === "string" ? normalizeFsPath(body.cwd) : "";
    const pluginDirs = Array.isArray(body.pluginDirs)
      ? body.pluginDirs.filter((p: unknown): p is string => typeof p === "string")
      : [];
    // Section 02 (iterate 3) — allow callers to pass an explicit projectId
    // at creation. Defaults to UNASSIGNED_PROJECT_ID via the store. Invalid
    // ids are rejected symmetrically with PATCH so the TaskBoard inline
    // form can't leak a stale project id from a deleted project.
    let projectId: string | undefined;
    if (typeof body.projectId === "string" && body.projectId.trim()) {
      const candidate = body.projectId.trim();
      const validation = validateProjectIdOrError(candidate, getKnownProjectIds);
      if (validation) return c.json(validation, 400);
      projectId = candidate;
    }

    // 2026-04-23 — Phase persisted on CREATION when the project's actions
    // catalog validates the id. Server derives phaseLabel from the
    // catalog entry — client-sent label is intentionally dropped to avoid
    // label drift when the UI caches stale actions.json.
    //
    // Reject (not silently drop) when phase is supplied without a
    // resolvable project — the client has no way to discover which phases
    // are valid without a catalog, so sending phase there is a bug.
    let phase: string | undefined;
    let phaseLabel: string | undefined;
    const rawPhase =
      typeof body.phase === "string" && body.phase.trim()
        ? body.phase.trim()
        : undefined;
    if (rawPhase) {
      if (!projectId) {
        return c.json(
          {
            error: "phase_requires_project",
            detail:
              "Phase cannot be validated without a projectId — " +
              "unassigned tasks have no actions catalog.",
          },
          400,
        );
      }
      const project = getProjectById?.(projectId);
      if (!project) {
        return c.json(
          {
            error: "phase_requires_project",
            detail: `Phase cannot be validated — project '${projectId}' has no resolvable catalog.`,
          },
          400,
        );
      }
      const loaded = loadActionsForProjectRecord(project);
      const match = loaded.actions.phases.find((p) => p.id === rawPhase);
      if (!match) {
        return c.json(
          {
            error: "invalid_phase",
            detail: `Phase '${rawPhase}' is not in this project's actions catalog.`,
            allowed: loaded.actions.phases.map((p) => p.id),
          },
          400,
        );
      }
      phase = match.id;
      phaseLabel = match.label;
    }

    // iterate/multi-session-run-orchestrator-v2 — Phase-task linkage
    // (review O #5/#6 + plan A4/A6.5). When the body carries phase-task
    // metadata, validate the shapes here and reuse an existing
    // non-terminal shadow if one already maps to the same phaseTaskId
    // (idempotency for repeat Continue Pipeline clicks).
    const phaseTaskRefs = resolvePhaseTaskCreateFields(body);
    if ("error" in phaseTaskRefs) {
      return c.json(phaseTaskRefs.error, phaseTaskRefs.status);
    }
    if (phaseTaskRefs.phaseTaskId) {
      const existing = store.findByPhaseTaskId(phaseTaskRefs.phaseTaskId);
      if (existing) {
        return c.json({ task: withLiveSession(existing, ptyManager), reused: true });
      }
    }

    // iterate-2026-11-30-task-cwd-project-path — a missing/blank cwd resolves
    // to the named project's path. The old fallback was process.cwd(): the
    // webui server's OWN directory, so an API-created task launched Claude
    // inside the webui repo. With no resolvable path the create is refused.
    // Placed after the phase-task reuse above so an idempotent repeat create
    // still returns the existing task.
    const projectPath = projectId
      ? normalizeFsPath(getProjectById?.(projectId)?.path ?? "")
      : "";
    // A wake task needs no project (WU 4's first question): its cwd defaults to the leads folder.
    const cwd = rawCwd || projectPath || (gate.wake ? (deps.leadsRoot ?? "") : "");
    if (!cwd) {
      return c.json(
        {
          error: "cwd_required",
          detail:
            "No working directory: send `cwd`, or a `projectId` whose project has a path.",
        },
        400,
      );
    }

    // 2026-05-05 — Save-to-Backlog wiring. Persist the chosen action id at
    // create-time so a later TaskCard "Launch" click can recover the right
    // command_template. Catalog membership is not validated here — the
    // /launch handler already rejects unknown ids (`unknown_action_id` 400).
    const createActionId =
      typeof body.actionId === "string" && body.actionId.trim().length > 0
        ? body.actionId.trim()
        : undefined;

    // iterate-2026-05-14 lead-foundation-task-schema, widened 2026-08-16 —
    // six user-creatable routing fields land here with soft-drop semantics.
    // A 2.0 task keeps these as the board fields of its change, which have limits.
    const tooLarge = swBoardRefusalFor(projectId ? getProjectById?.(projectId) : undefined, body);
    if (tooLarge) return c.json({ error: tooLarge, detail: tooLarge }, 400);
    const leadFields = readLeadCreateFields(body);

    // iterate-2026-05-18-edit-task-dialog — persist the description on
    // create so "Save to Backlog" no longer drops it.
    const descResult = normalizeDescription(body.description);
    if (!descResult.ok) {
      return c.json(
        { error: "invalid_description", detail: descResult.error },
        400,
      );
    }

    // Codex Light §3.5/AC1 — the per-task RuntimeToggle's value, sent by
    // NewTaskModal/NewIterateModal/NewPipelineModal. Narrowed the same way
    // sdk-sessions-store.ts's own default narrows it (spec-reviewer
    // finding: this field was previously dropped on the floor here, so
    // every task created through the normal UI silently landed on
    // runtime="claude" regardless of what the operator picked).
    const runtime = body.runtime === "codex" ? "codex" : undefined;

    const explicit=body.assignAssistant===true;
    const swDraft=createActionId==="new-iterate"&&!!projectId&&getProjectById?.(projectId)?.settings?.shipwrightVersion==="2.0";
    if(explicit&&(gate.wake||swDraft||runtime==="codex"||!assignmentTarget(deps.leadsRoot,leadFields.domain)||phaseTaskRefs.phaseTaskId||phaseTaskRefs.runId))return c.json({error:"invalid_assistant_assignment",detail:"Choose an available assistant for a new Claude Board task."},400);
    const task = store.create({
      title,
      cwd,
      pluginDirs,
      projectId,
      phase,
      phaseLabel,
      actionId: createActionId,
      description: descResult.value,
      sessionUuid: phaseTaskRefs.sessionUuid,
      phaseTaskId: phaseTaskRefs.phaseTaskId,
      runId: phaseTaskRefs.runId,
      parentRunMaster: phaseTaskRefs.parentRunMaster,
      runtime,
      ...leadFields,
    });
    // An opted-in custom Codex action requires the template-preserving mechanism.
    // Never accept a Codextender mode stamp from the request body.
    if (runtime === "codex" && projectId && createActionId) {
      const project = getProjectById?.(projectId);
      const actions = project && loadActionsForProjectRecord(project).actions.actions;
      const action = Array.isArray(actions) ? actions.find((entry) => entry?.id === createActionId) : undefined;
      if (action?.runtime_default === "codex" || (Array.isArray(action?.modal_fields) && action.modal_fields.includes("runtime"))) {
        task.codexIntegrationMode = "codextender";
      }
    }
    Object.assign(task, readFixNowTriageId(body), gate.fields);
    const assignmentId = explicit ? newAssignmentId() : undefined;
    applySwDraftFields(task, body, projectId ? getProjectById?.(projectId) : undefined);
    try {
      await store.persist(assignmentId ? sessions => {
        const current = sessions.get(task.taskId);
        if (!current || current.domain !== leadFields.domain) throw new Error("Assignment changed before saving");
        current.assistantAssignmentId = assignmentId;
      } : undefined);
    } catch (err) {
      const current = store.get(task.taskId);
      if (assignmentId && current?.assistantAssignmentId === assignmentId) delete current.assistantAssignmentId;
      // Not saved: take the new row back out, so a retry with the same key is not answered "reused" for a row that never reached the disk.
      if ((err as NodeJS.ErrnoException)?.code === "ELOCKED") {
        store.delete(task.taskId);
        return c.json({ error: "task_list_locked", message: "the task list is locked, retry" }, 409);
      }
      throw err;
    }
    // Retention of finished wake tasks (core/wake-task-retention.ts), after the new row is safe: the oldest beyond the kept number go.
    // A row whose terminal still runs is never removed (its process would be left without a row).
    const assistant = gate.wake ? wakeAssistantOf(task) : null;
    if (assistant !== null) {
      const stale = doneWakeTasksToPrune(store.list(), assistant).filter((old) => ptyManager.get(old.taskId) === undefined);
      for (const old of stale) store.delete(old.taskId);
      if (stale.length > 0) await store.persist().catch((err) => console.warn(`[wake-retention] prune not saved: ${(err as Error).message}`));
    }
    return c.json({ task: withLiveSession(store.get(task.taskId) ?? task, ptyManager) });
  };
}
