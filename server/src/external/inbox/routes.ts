/*
 * external/inbox/routes.ts — GET /api/external/inbox + POST /inbox/:toolUseId/dismiss.
 *
 * Aggregates pending interactions across all tracked tasks:
 *   - `ask_tool` — an unanswered AskUserQuestion tool_use in the JSONL.
 *   - `text_question` — a plain-text end-of-turn question detected by
 *     `detectAwaitingUserQuestion`.
 *   - `terminal_prompt` — a waiting picker visible in the LIVE headless
 *     mirror but not (yet) journaled to the JSONL.
 *   - `lead_question` — a leadwright follow-up WRITTEN onto the task's
 *     `description` (FR-04.19), not derived from a JSONL/terminal read
 *     — see `./_lead.ts`.
 *   - `codex_watcher` — a notice from `CodexTaskObserver`'s ephemeral,
 *     in-memory snapshot (failed deliveries and launch confirmations) — see `./_codex.ts`.
 *   - `codex_approval` / `codex_error` — a pending Codex approval dialog or
 *     a structured Codex error visible in the LIVE embedded terminal
 *     (Codex Light §5.3/AC6), independent of the silence-timer/oracle loop
 *     — see `./_codex.ts`.
 *
 * Precedence: ask_tool > terminal_prompt > text_question. terminal_prompt
 * is a post-pass over the JSONL-derived set so the mtime-keyed cache
 * stays byte-identical. `lead_question`, `codex_watcher`, `codex_approval`
 * and `codex_error` are each independent of that precedence.
 *
 * Phase A4 hot-path: per-session derive cache — see `./_cache.ts`, filled at
 * server start (`./_prime.ts`). JSONL cold-path + terminal_prompt post-pass live
 * in `./_derive.ts` to keep this shell ≤ 300 LOC.
 */

import { Hono } from "hono";

import { SessionWatcher } from "../../core/session-watcher.js";
import { SdkSessionsStore } from "../../core/sdk-sessions-store.js";

import { inboxDeriveCache } from "./_cache.js";
import { primeSlowReads } from "./_prime.js";
import { deriveInboxFromJsonl, appendTerminalPrompts } from "./_derive.js";
import {
  appendLeadQuestions,
  extractLeadQuestionBody,
  LEAD_QUESTION_DISMISS_PREFIX,
} from "./_lead.js";
import { appendPhaseGates } from "./_phase-gate.js";
import { createSwAnswerRouter, type SwAnswerRouterDeps } from "./_sw-answer.js";
import { swInboxEntries } from "../../core/sw-inbox.js";
import { getSharedSwStatusReader } from "../../core/sw-status-reader.js";
import { shipwrightVersionOf } from "../../core/shipwright-version.js";
import { appendCodexObserverNotices, appendCodexTerminalSignals } from "./_codex.js";
import type { CodexTaskObserver } from "../../core/codex-task-observer.js";
import type { AggregatedEntry } from "./_types.js";

export interface InboxRouterDeps extends Pick<SwAnswerRouterDeps, "operatorGuard" | "swRunCommands"> {
  store: SdkSessionsStore;
  watcher: SessionWatcher;
  ptyManager: {
    get(taskId: string): unknown;
    peekTerminalText?(taskId: string): string | null;
  };
  /**
   * Codex Light AC6 — optional so pre-existing callers/tests that don't
   * construct a `CodexTaskObserver` keep working; production (index.ts)
   * wires the singleton. Absent → the inbox emits no `codex_watcher` rows.
   */
  codexWatcher?: Pick<CodexTaskObserver, "snapshot">;
  /** WU 4A2 — `assistant_session` rows (assistant-start/liveness-route.ts); presence-gated there. */
  assistantNotices?: () => AggregatedEntry[];
  getProjectById?: (id: string) => { settings?: { shipwrightVersion?: "1.0" | "2.0" } } | undefined;
  /** With getProjectById: the 2.0 projects whose open product decisions are listed. */
  getKnownProjectIds?: () => Iterable<string>;
  swReader?: SwAnswerRouterDeps["swReader"]; // test seam; default: the shared 2.0 status reader
  /** Production only: read every open transcript after server start, so the first open does not wait. */
  primeOnStart?: boolean;
  /** Where the found session files are kept between restarts. */
  locationsFile?: string;
}

export function createInboxRouter(deps: InboxRouterDeps): Hono {
  const app = new Hono();
  const { store, watcher, ptyManager, codexWatcher, assistantNotices } = deps;

  const swAnswers = createSwAnswerRouter(deps); // the answers of 2.0 questions

  const primed = deps.primeOnStart ? primeSlowReads({ store, watcher, locationsFile: deps.locationsFile }) : null;

  app.get("/api/external/inbox", async (c) => {
    await primed; // a request during the start-up read waits for it instead of reading twice
    const { entries, storeDirty } = await deriveInboxFromJsonl({
      store,
      watcher,
    });
    appendTerminalPrompts(entries, { store, ptyManager });
    appendLeadQuestions(entries, { store });
    if (codexWatcher) appendCodexObserverNotices(entries, { store, codexWatcher });
    appendCodexTerminalSignals(entries, { store, ptyManager });
    await appendPhaseGates(entries, {
      store,
      skipProject: (id) => {
        const settings = deps.getProjectById?.(id)?.settings;
        return shipwrightVersionOf(settings) === "2.0";
      },
    });
    // FR-01.82: a work session's waiting row only when nothing above lists the task already.
    const listed = new Set(entries.map((e) => e.taskId));
    if (assistantNotices) entries.push(...assistantNotices().filter((n) => !(n.kind === "assistant_session" && n.noticeKind === "waiting" && listed.has(n.taskId))));
    if (storeDirty) await store.persist();
    // `x-shipwright-inbox: open`: the Inbox itself is showing, not only the count every page asks for.
    const swRows = swInboxEntries(deps, deps.swReader ?? getSharedSwStatusReader(), c.req.header("x-shipwright-inbox") === "open");
    swAnswers.observe(swRows);
    return c.json({ items: [...entries, ...swRows] });
  });

  app.route("/", swAnswers.app);

  app.post("/api/external/inbox/:toolUseId/dismiss", async (c) => {
    const toolUseId = c.req.param("toolUseId");
    for (const task of store.list()) {
      if (!task.inbox.pendingToolUseIds.includes(toolUseId)) continue;
      const dismissed = new Set(task.inbox.dismissedToolUseIds);
      dismissed.add(toolUseId);
      store.patch(task.taskId, {
        inbox: {
          pendingToolUseIds: task.inbox.pendingToolUseIds.filter(
            (id) => id !== toolUseId,
          ),
          dismissedToolUseIds: Array.from(dismissed),
          lastProcessedByteOffset: task.inbox.lastProcessedByteOffset,
        },
      });
      // Phase A4 — bust the derive cache for this session so the next
      // GET /inbox call reflects the reduced pending set immediately.
      inboxDeriveCache.delete(task.sessionUuid);
      await store.persist();
      return c.json({ ok: true, taskId: task.taskId });
    }
    // lead_question dismiss — the id is `lq-<taskId>`, not a JSONL toolUseId
    // (a written kind has no toolUseId at all). Reuses `dismissedToolUseIds`
    // as a generic dismissed-id set rather than adding a parallel field.
    if (toolUseId.startsWith(LEAD_QUESTION_DISMISS_PREFIX)) {
      const taskId = toolUseId.slice(LEAD_QUESTION_DISMISS_PREFIX.length);
      const task = store.get(taskId);
      if (
        task &&
        extractLeadQuestionBody(task.description) !== null &&
        !task.inbox.dismissedToolUseIds.includes(toolUseId)
      ) {
        store.patch(task.taskId, {
          inbox: {
            pendingToolUseIds: task.inbox.pendingToolUseIds,
            dismissedToolUseIds: [
              ...task.inbox.dismissedToolUseIds,
              toolUseId,
            ],
            lastProcessedByteOffset: task.inbox.lastProcessedByteOffset,
          },
        });
        await store.persist();
        return c.json({ ok: true, taskId: task.taskId });
      }
    }
    return c.json(
      { ok: false, error: "toolUseId not found in any pending set" },
      404,
    );
  });

  return app;
}
