/*
 * external/transcript/routes.ts — GET /api/external/tasks/:id/transcript.
 *
 * STATELESS byte-offset read (CLAUDE.md rule 4 + plan-d-double-prime hard
 * rule #2 "Server is stateless on transcript reads"). Multi-tab works by
 * construction — two parallel fetches with the same fromByte +
 * expectFingerprint return identical bytes.
 *
 * Status discriminated union on `status`:
 *   { status: "ok", chunk, task }
 *   { status: "missing", task }
 *   { status: "rotated", task, currentFingerprint }
 *
 * Also drives the active/idle decay state machine — see comments inline
 * for the new-plain pty-up exception (ADR-085, generalized to every
 * Codex-runtime task regardless of actionId by ADR-309) and
 * AWAITING-external-start re-launch path.
 */

import { Hono } from "hono";

import { SessionWatcher } from "../../core/session-watcher.js";
import {
  SdkSessionsStore,
  type ExternalTask,
  type ExternalTaskState,
} from "../../core/sdk-sessions-store.js";

import {
  ACTIVE_IDLE_THRESHOLD_MS,
  IDLE_REACTIVATE_THRESHOLD_MS,
  parseIntSafe,
  withLiveSession,
} from "../_shared/helpers.js";
import { isCodexNonCodextenderTask } from "../launch/runtime-chokepoint.js";
import { liveChatOf } from "../_shared/live-chat.js";

/** Server maximum for `tailBytes`; a larger value is clamped. */
const MAX_TAIL_BYTES = 8 * 1024 * 1024;

export interface TranscriptRouterDeps {
  store: SdkSessionsStore;
  watcher: SessionWatcher;
  ptyManager: { get(taskId: string): unknown };
}

export function createTranscriptRouter(deps: TranscriptRouterDeps): Hono {
  const app = new Hono();
  const { store, watcher, ptyManager } = deps;

  app.get("/api/external/tasks/:id/transcript", async (c) => {
    const task = store.get(c.req.param("id"));
    if (!task) return c.json({ error: "Task not found" }, 404);

    const fromByte = parseIntSafe(c.req.query("fromByte"), 0);
    const expectFingerprint = c.req.query("expectFingerprint") ?? null;
    const rawTail = c.req.query("tailBytes");
    if (rawTail !== undefined && !(/^\d+$/.test(rawTail) && Number(rawTail) > 0)) {
      return c.json({ error: "tailBytes must be a positive integer" }, 400);
    }
    const tailBytes = rawTail === undefined ? undefined : Math.min(Number(rawTail), MAX_TAIL_BYTES);

    const result = await watcher.readChunk({
      sessionUuid: task.sessionUuid,
      fromByte,
      expectFingerprint,
      tailBytes,
    });

    // D06/F04 (iterate-2026-07-10-transcript-state-guards) — terminal states
    // are IMMUTABLE from poll results. A task the user completed/closed weeks
    // ago (state=done) or one that failed to launch (state=launch_failed) must
    // never be resurrected by a background transcript poll: not to
    // `jsonl_missing` when Claude's 30-day cleanup deletes the JSONL, and not
    // back to `active` when a JSONL happens to sit under its uuid.
    const isTerminalState =
      task.state === "done" || task.state === "launch_failed";

    // Apply state-machine transitions based on probe outcome + mtime.
    if (result.status === "missing") {
      if (
        task.firstJsonlObservedAt &&
        task.state !== "jsonl_missing" &&
        // iterate-2026-05-17-move-to-backlog (FR-01.32) — a task moved
        // back to the Backlog is sticky: a transient JSONL-probe miss
        // must NOT yank a `draft` task into `jsonl_missing` (which would
        // relocate it out of the Backlog column).
        task.state !== "draft" &&
        // D06/F04 — done / launch_failed never flip to jsonl_missing.
        !isTerminalState
      ) {
        store.patch(task.taskId, { state: "jsonl_missing" });
        await store.persist();
      } else if (
        // iterate-2026-05-08 v0.8.7 AC-1 — `new-plain` tasks never write
        // JSONL (per known_issues.md). Without this branch, AC-4's pty-up
        // active-state never decays back to `idle` after pty-kill, so the
        // header CTA stays empty (Resume only renders for state=idle).
        //
        // iterate-2026-09-20-codex-liveness-transition — a Codex-runtime
        // task never writes a Claude JSONL under any actionId either, so
        // once the ws-upgrade-handler.ts AC-4 sibling fix lets it reach
        // `active`, the SAME decay gap applies: without `runtime ===
        // "codex"` here too, a Codex task whose pty has already gone
        // would be stuck `active` forever instead of decaying to `idle`
        // (external review, GLM, 2026-09-20 — flagged as the same
        // conceptual edit left inconsistent if deferred).
        //
        // Codextender integration Part B.6 companion fix — EXCLUDED from
        // that generalization here too via the shared
        // `isCodexNonCodextenderTask` predicate (runtime-chokepoint.ts),
        // mirroring ws-upgrade-handler.ts's own companion fix: a
        // Codextender task drives ordinary `claude` and DOES write a real
        // `.jsonl`, so it never reaches `active` via the early-flip path
        // this branch backstops in the first place (`task.state ===
        // "active"` below is structurally unreachable for it during a
        // missing-JSONL window) — kept explicit rather than relying on
        // that invariant holding forever.
        (task.actionId === "new-plain" || isCodexNonCodextenderTask(task)) &&
        task.state === "active" &&
        ptyManager.get(task.taskId) === undefined &&
        !(isCodexNonCodextenderTask(task) && liveChatOf(task.taskId)) // a Codex chat runs without a terminal
      ) {
        store.patch(task.taskId, { state: "idle" });
        await store.persist();
      }
      return c.json({
        status: "missing",
        task: withLiveSession(store.get(task.taskId), ptyManager),
      });
    }

    if (result.status === "rotated") {
      return c.json({
        status: "rotated",
        task: withLiveSession(task, ptyManager),
        currentFingerprint: result.currentFingerprint,
      });
    }

    const now = Date.now();
    // iterate-2026-07-22-…-single-walk — the mtime comes off the location
    // `readChunk` already resolved, not a SECOND `~/.claude/projects` walk for
    // the same file (~0.45 ms per walk, and the read beside it is now ~0.2 ms).
    // Side effect, deliberate: a JSONL deleted between the two former walks
    // used to yield `mtime = 0`, which `now - 0 > ACTIVE_IDLE_THRESHOLD_MS`
    // read as "idle for decades" and knocked a live task to `idle`. One walk
    // cannot disagree with itself, and this mtime now matches the fingerprint
    // the client is handed in the same response.
    const mtime = result.location.mtimeMs;

    const patch: Partial<ExternalTask> = {};
    let nextState: ExternalTaskState = task.state;
    // D06/F04 — terminal states (done, launch_failed) never transition on a
    // poll. Skipping the whole transition block keeps a closed task from
    // being resurrected to `active` via the `!firstJsonlObservedAt` arm (the
    // too-narrow exemption a `done` row with no recorded observation hit).
    if (isTerminalState) {
      // no-op — state is immutable; mtime bookkeeping below is skipped too.
    } else if (!task.firstJsonlObservedAt) {
      // First JSONL ever observed for this task — record the timestamp
      // regardless of state.
      patch.firstJsonlObservedAt = new Date().toISOString();
      // iterate-2026-05-17-move-to-backlog (FR-01.32 / AC-3) — a task
      // moved back to the Backlog BEFORE its launch produced a JSONL is
      // `draft` with `firstJsonlObservedAt` still unset. When that launch
      // (already dispatched) finally writes a JSONL, this poll must NOT
      // bump the task out of the Backlog into `active`.
      if (!(task.state === "draft" && task.launchedAt)) {
        nextState = "active";
      }
    } else if (
      task.state === "jsonl_missing" ||
      task.state === "awaiting_external_start"
    ) {
      // awaiting_external_start: re-launch / resume case where JSONL
      // already exists from a prior session.
      nextState = "active";
    } else if (
      task.state === "active" &&
      now - mtime > ACTIVE_IDLE_THRESHOLD_MS
    ) {
      // iterate-2026-05-11 v0.9.3 AC-1 (ADR-085) — for `new-plain` tasks
      // the JSONL mtime is meaningless (Claude doesn't write to it until
      // the user types their first message inside the TUI). The
      // AUTHORITATIVE active→idle signal is pty entry gone (the v0.8.7
      // AC-1 path inside the result="missing" branch).
      if (
        task.actionId === "new-plain" &&
        ptyManager.get(task.taskId) !== undefined
      ) {
        // Keep nextState = task.state (active).
      } else {
        nextState = "idle";
      }
    } else if (
      task.state === "idle" &&
      now - mtime <= IDLE_REACTIVATE_THRESHOLD_MS
    ) {
      nextState = "active";
    }
    if (nextState !== task.state) {
      patch.state = nextState;
    }
    // D06/F23 — dirty-check the mtime: only record it when it actually moved.
    // An idle task whose JSONL mtime is unchanged for hours must NOT rewrite
    // sdk-sessions.json (a full JSON.stringify of ALL tasks) on every 1 s poll.
    // Terminal states are fully immutable from poll results (spec-literal): the
    // transcript chunk is read live every poll (byte-offset driven, NOT gated
    // on this field), so a done row skipping mtime never truncates the view.
    if (!isTerminalState && mtime !== (task.lastJsonlSeenMtimeMs ?? 0)) {
      patch.lastJsonlSeenMtimeMs = mtime;
    }
    // D06/F23 — persist only when something changed. No diff → no write.
    if (Object.keys(patch).length > 0) {
      store.patch(task.taskId, patch);
      await store.persist();
    }

    return c.json({
      status: "ok",
      chunk: result.chunk,
      task: withLiveSession(store.get(task.taskId), ptyManager),
    });
  });

  return app;
}
