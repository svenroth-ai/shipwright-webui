/*
 * external/tasks/list-get.ts — GET /api/external/tasks +
 * GET /api/external/tasks/:id.
 *
 * Both endpoints augment serialized tasks with:
 *   - `liveSession` (Iterate G ADR-095) — derived from
 *     `ptyManager.get(taskId) !== undefined`.
 *   - `lastJsonlSeenMtimeMs` (ADR-102) — a LIVE JSONL mtime overlaid on
 *     the persisted store row so the header Resume-CTA gate is not fed a
 *     stale value between transcript polls.
 */

import type { Hono } from "hono";

import { SessionWatcher } from "../../core/session-watcher.js";
import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { swCardsFor, type SwProject } from "../../core/sw-board.js";
import { withSwCardActions } from "./sw-card-actions.js";
import { sharedSwFindingLinks } from "../../core/sw-finding-links.js";
import { getSharedSwStatusReader, type SwStatusReader } from "../../core/sw-status-reader.js";
import {
  withLiveJsonlMtime,
  withLiveSession,
} from "../_shared/helpers.js";
import { isCodexNonCodextenderTask } from "../launch/runtime-chokepoint.js";
import { sendListJson } from "./_list-response.js";
import { locationIndexFor } from "./_location-index.js";

export function registerTasksListGet(
  app: Hono,
  deps: {
    store: SdkSessionsStore;
    watcher: SessionWatcher;
    ptyManager: { get(taskId: string): unknown };
    /** Projects whose 2.0 changes `?changes=only` answers; none when omitted. */
    listProjects?: () => SwProject[];
    swReader?: SwStatusReader;
  },
): void {
  const { store, watcher, ptyManager } = deps;
  const locations = locationIndexFor(watcher);

  app.get("/api/external/tasks", async (c) => {
    // Section 02 — optional ?projectId=<id> filter. Unvalidated on read
    // (unknown id → empty list, not 400) because an orphaned URL from a
    // deleted project is a benign state, not a user error.
    const filter = c.req.query("projectId");
    // 2.0 changes are read-only cards, not stored tasks: only the board asks
    // for them (`?changes=only`), so every other consumer is unaffected.
    // The Triage page asks only for the changes that took up a finding (`?changes=linked`).
    const changes = c.req.query("changes");
    if (changes === "only" || changes === "linked") {
      const projects = (deps.listProjects?.() ?? []).filter((p) => !filter || p.id === filter);
      const reader = deps.swReader ?? getSharedSwStatusReader();
      const tasks = changes === "linked"
        ? sharedSwFindingLinks.linkedCards(projects, reader)
        : withSwCardActions(projects, sharedSwFindingLinks.decorate(projects, swCardsFor(projects, reader), reader), reader);
      return sendListJson(c, { tasks });
    }
    // iterate-2026-08-16-v1-lead-fields-tag-filter — optional exact-match
    // ?tag=<value> filter (leadwright triage-v1-v4a.md FR-04.09: a cheap
    // lookup over the interface instead of scanning every session's JSONL).
    // NOT an atomic/idempotent check-and-create (doubt-review finding,
    // Stage 3): unlike findByPhaseTaskId()'s in-request check before
    // store.create(), a GET-then-POST across two daemon requests has a
    // TOCTOU race — duplicate-prevention across concurrent daemon writers
    // is the CALLER's responsibility, not this filter's. c.req.query()
    // takes only the FIRST value on a repeated param, matching ?projectId=.
    // Applied BEFORE the location lookup so it only asks for matched tasks.
    const tagFilter = c.req.query("tag");
    // wake-session WU 4 (FR-01.78): wake tasks are internal. No list shows them unless the caller asks for them by
    // `?kind=wake` (the assistant page's Doing now); one rule here, so no future list consumer has to repeat it.
    const wakeOnly = c.req.query("kind") === "wake";
    // `?kind=wake` answers the open ones only (a done wake is never shown, and each row costs a transcript lookup below).
    const all = store.list().filter((t) => (t.leadTaskKind === "wake") === wakeOnly && !(wakeOnly && t.state === "done"));
    let filtered = filter ? all.filter((t) => t.projectId === filter) : all;
    if (tagFilter) filtered = filtered.filter((t) => t.tags?.includes(tagFilter));
    // A Codex task (outside Codextender mode) never writes a Claude transcript: none is awaited for it.
    const claude = filtered.filter((t) => !isCodexNonCodextenderTask(t));
    const locs = await locations.locate(
      filtered.map((t) => t.sessionUuid),
      claude.filter((t) => (t.state !== "done" && t.state !== "draft") || ptyManager.get(t.taskId) !== undefined).map((t) => t.sessionUuid),
      new Map(claude.filter((t) => ptyManager.get(t.taskId) !== undefined).map((t) => [t.sessionUuid, t.cwd])),
      new Map(claude.map((t) => [t.sessionUuid, t.cwd])),
    );
    const tasks = filtered.map((t) =>
      withLiveJsonlMtime(
        withLiveSession(t, ptyManager),
        locs.get(t.sessionUuid.toLowerCase())?.mtimeMs,
      ),
    );
    return sendListJson(c, { tasks });
  });

  app.get("/api/external/tasks/:id", async (c) => {
    const task = store.get(c.req.param("id"));
    if (!task) return c.json({ error: "Task not found" }, 404);
    const loc = await watcher.findByUuid(task.sessionUuid);
    return c.json({
      task: withLiveJsonlMtime(withLiveSession(task, ptyManager), loc?.mtimeMs),
    });
  });
}
