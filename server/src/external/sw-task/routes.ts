/*
 * external/sw-task/routes.ts — the task page of a Shipwright 2.0 change.
 *
 * A change is not a stored task: its id is `sw:<project>:<change>`. This router
 * is mounted BEFORE the task routers and answers every such id; all other ids
 * pass through untouched. Reading works from the project snapshot, the change
 * export and the document command. The one write here is the card's board
 * column (WebUI data only); every other writing method is refused, so no route
 * that launches, forks, closes or deletes ever sees such an id.
 */

import { Hono, type Context, type Next } from "hono";

import { getConfig } from "../../config.js";
import { swChatFrame } from "../../core/sw-chat.js";
import { isBoardColumn } from "../../core/board-column.js";
import { isSwProject, readSwSnapshot, swTaskCards, type SwTaskCard } from "../../core/sw-board.js";
import { getSharedSwBoardStore, type SwBoardStore } from "../../core/sw-board-store.js";
import { getSharedSwChangeReader, type SwChangeReader } from "../../core/sw-change-reader.js";
import { swKnownChange } from "../../core/sw-known.js";
import { swLateChangeNote } from "../../core/sw-late-failures.js";
import { swCurrentTask } from "../../core/sw-current-task.js";
import { swNewestRunEndedAt } from "../../core/sw-ended-run.js";
import { swOfferedActions } from "../../core/sw-continue.js";
import type { SwDocuments } from "../../core/sw-documents.js";
import { swStandingRunFailure, swNewestRun, swRunFolder } from "../../core/sw-last-run.js";
import { buildSwMissionContext, SW_SPEC_DOCUMENT_ID } from "../../core/sw-mission.js";
import { createSwSpecReader, type SwSpecReader } from "../../core/sw-spec-reader.js";
import { swRunAgain } from "../../core/sw-start.js";
import type { SwStartRun } from "../../core/sw-runner.js";
import { sharedSwStopRequests, type SwStopRequests } from "../../core/sw-stop.js";
import { swWarmWorktreeCapabilities } from "../../core/sw-capabilities.js";
import { getSharedSwTurnReader, type SwTurnReader } from "../../core/sw-turns.js";
import { swTurnRunnerOn } from "../../core/sw-turn-grants.js";
import { markSwDelivered, startSwLost, swChatLive } from "../../chat/chat-sw.js";
import { getSharedSwStatusReader, type SwStatusFreshness, type SwStatusReader, type SwStatusRefresher } from "../../core/sw-status-reader.js";
import { hasSwEntry } from "../../core/shipwright-version.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import type { CliChildSpawnFn } from "../../core/cli-child-spawn.js";
import { swBusy, swBusyKey } from "../sw-start/continue-change.js";
import { createSwStartRouter, type SwStartRouterDeps } from "../sw-start/routes.js";

const SW_UNREAD_MS = 5 * 60_000;

export const SW_READ_ONLY_REASON =
  "This is a Shipwright 2.0 change. Its task page only shows it; answer its questions in the Inbox and do everything else with the sw command in its project.";

export interface SwTaskRouterDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  status?: SwStatusReader & Partial<SwStatusFreshness>;
  changes?: SwChangeReader;
  turns?: SwTurnReader;
  documents?: SwDocuments;
  /** Where the runs of this server are kept; the server's data folder. */
  dataDir?: string;
  stops?: SwStopRequests;
  /** Handed to the write routes mounted here. */
  spawn?: CliChildSpawnFn;
  startRun?: SwStartRun;
  refresher?: Pick<SwStatusRefresher, "refresh">;
  hasEntry?: (projectPath: string) => boolean;
  drafts?: SwStartRouterDeps["drafts"];
  operatorGuard?: SwStartRouterDeps["operatorGuard"];
  /** The changes being written to; shared with the Inbox answer route. */
  busy?: Set<string>;
  /** The WebUI's own board data of 2.0 changes. */
  board?: SwBoardStore;
}

export const SW_STARTING = "The change is starting. The chat opens once its author session exists.";

/** `sw:<project>:<change>`; a key starting with ":" is a notice card, not a change. */
export function parseSwTaskId(id: string): { projectId: string; changeId: string } | null {
  const match = /^sw:([^:]+):([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(id);
  return match ? { projectId: match[1], changeId: match[2] } : null;
}

interface Bound {
  project: ExternalRouteProjectView;
  changeId: string;
  task: SwTaskCard;
}

export function createSwTaskRouter(deps: SwTaskRouterDeps): Hono {
  const app = new Hono();
  const hasEntry = deps.hasEntry ?? hasSwEntry;
  // Changes started a moment ago that could not be read yet: not "not found" before the next status read.
  const unread = new Map<string, number>();
  const specs: SwSpecReader = createSwSpecReader({ documents: deps.documents });
  const stops = deps.stops ?? sharedSwStopRequests;
  const dataDir = (): string => deps.dataDir ?? getConfig().registryDir;
  const writing = (projectPath: string, changeId: string): boolean => (deps.busy ?? swBusy).has(swBusyKey(projectPath, changeId));

  /** The change as its board card, from the shared project snapshot; a change the snapshot does not list is unknown. */
  const bind = (taskId: string): Bound | null => {
    const parsed = parseSwTaskId(taskId);
    const project = parsed ? deps.getProjectById?.(parsed.projectId) : undefined;
    if (!parsed || !project?.path || !isSwProject(project)) return null;
    const snapshot = readSwSnapshot(project, deps.status ?? getSharedSwStatusReader(), hasEntry);
    const card = swTaskCards(project, snapshot, deps.board).find((c) => c.taskId === taskId);
    const started = `${parsed.projectId}:${parsed.changeId}`;
    if (card) {
      unread.delete(started);
      return { project, changeId: parsed.changeId, task: card };
    }
    if (snapshot.status && !((unread.get(started) ?? 0) > Date.now())) return null;
    // The project is not read yet (or that failed, which the note says): the page opens and is asked again.
    const notice = swTaskCards(project, { status: null, error: snapshot.status ? null : snapshot.error })[0];
    const waiting: SwTaskCard & { swPending: true } = {
      ...notice,
      taskId,
      title: parsed.changeId,
      state: "idle",
      readOnlyNote: snapshot.error ? notice.readOnlyNote : undefined,
      swPending: true,
    };
    return { project, changeId: parsed.changeId, task: waiting };
  };

  const placeCard = async (c: Context, id: string): Promise<Response> => {
    const body = (await c.req.json().catch(() => null)) as { column?: unknown } | null;
    const column = body?.column;
    if (!isBoardColumn(column)) return c.json({ error: "invalid_column", column: column ?? null }, 400);
    const bound = bind(id);
    if (!bound) return c.json({ error: "Task not found" }, 404);
    if ((bound.task as SwTaskCard & { swPending?: boolean }).swPending) {
      return c.json({ error: "The change is not read yet. Try again in a moment." }, 409);
    }
    const board = deps.board ?? getSharedSwBoardStore();
    try {
      // Delivered as the card shows it now: a later delivery moves the card to Done.
      await board.saveColumn(bound.project.path!, bound.changeId, { column, delivered: bound.task.state === "done" });
    } catch (err) {
      return c.json({ error: `The column was not saved: ${err instanceof Error ? err.message : String(err)}` }, 500);
    }
    return c.json({ task: { ...bound.task, boardColumn: column } });
  };

  const handle = async (c: Context, next: Next): Promise<Response | void> => {
    const id = c.req.param("id") ?? "";
    if (!id.startsWith("sw:")) return next();
    const sub = new URL(c.req.url).pathname.split("/").slice(5).join("/");
    // The one POST that only asks: which paths named in the text can be opened. None: there is no session.
    if (sub === "session-file/probe") {
      const body = (await c.req.json().catch(() => null)) as { paths?: unknown } | null;
      const paths = Array.isArray(body?.paths) ? body.paths : [];
      return c.json({ results: paths.map(() => ({ openable: false, reason: "not_found" })) });
    }
    // The card's board column: the user's own, as for every card (CLAUDE.md rule 23). No `sw` command.
    if (sub === "column" && c.req.method === "POST") return placeCard(c, id);
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      return c.json({ error: SW_READ_ONLY_REASON, code: "sw_read_only" }, 409);
    }
    const bound = bind(id);
    if (!bound) return c.json({ error: "Task not found" }, 404);
    const { project, changeId } = bound;

    if (sub === "" || sub === "transcript") {
      // The header reads the change as the feed does, so the page does not contradict itself.
      const reader = deps.changes ?? getSharedSwChangeReader();
      const snapshot = reader.read(project.path, changeId);
      // A run that ended after that read began has made it old: read again at once, not after the pause.
      const ended = swNewestRunEndedAt(swRunFolder(dataDir(), project.id, changeId));
      if (!snapshot.error && snapshot.readAt !== undefined && ended !== null && snapshot.readAt < ended) reader.readNow?.(project.path, changeId);
      // Any read may be the one that shows a remembered stop as over.
      const stopping = snapshot.change ? stops.read(project.path ?? "", snapshot.change, swNewestRun(swRunFolder(dataDir(), project.id, changeId))) : null;
      const current = swCurrentTask(bound, snapshot, dataDir());
      // The page says it shows the last known values, as the other 2.0 pages do.
      if ((deps.changes ?? getSharedSwChangeReader()).kept?.(project.path, changeId)) Object.assign(current, { swKept: true });
      const asked = (deps.changes ?? getSharedSwChangeReader()).asked?.(project.path, changeId);
      if (asked?.reading) Object.assign(current, { swReading: true });
      if (asked?.error) Object.assign(current, { swReadError: asked.error });
      // Asked once: sw holds after the step it works on, and the page says so until the change shows the stop.
      if (stopping) Object.assign(current, { swStop: false, swStopping: true, ...(stops.endsStep(project.path ?? "", changeId) ? { swStoppingNow: true } : {}) });
      // "Resume" was answered and `sw` is at it: the change is not idle and is not resumed twice.
      if (writing(project.path, changeId)) Object.assign(current, { swResume: false, state: "active" });
      return c.json(sub === "" ? { task: current } : { status: "missing", task: current });
    }
    if (sub === "sw-chat") {
      const snapshot = (deps.changes ?? getSharedSwChangeReader()).read(project.path, changeId);
      const runs = swRunFolder(dataDir(), project.id, changeId);
      const stopping = snapshot.change ? stops.read(project.path ?? "", snapshot.change, swNewestRun(runs)) : null;
      // Only for a change that could be read: it says whether a run works.
      const turns = snapshot.change
        ? (deps.turns ?? getSharedSwTurnReader()).read(project.path!, changeId, snapshot.change.run_active === true, snapshot.change.last_activity)
        : undefined;
      if (turns) markSwDelivered(id, turns.entries);
      if (snapshot.change && !writing(project.path, changeId)) startSwLost(id, snapshot.change);
      // While `sw` is written to, what the last attempt said is not shown.
      const frame = swChatFrame(project.id, snapshot, runs, stopping, turns, writing(project.path, changeId));
      if (swChatLive(snapshot.change)) {
        frame.live = true;
        // The chat is open: what its Stop can do is read before it is pressed.
        swWarmWorktreeCapabilities(snapshot.change.worktree);
      }
      else if (swTurnRunnerOn() && snapshot.change?.client === "claude" && snapshot.change.run_active === true) {
        frame.items.push({ kind: "notice", id: "sw-starting", level: "info", text: SW_STARTING });
      }
      return c.json(!snapshot.change && !snapshot.error ? { ...frame, pending: true } : frame);
    }
    if (sub === "session-info") return c.json({ status: "missing" });
    if (sub === "answers") return c.json({ answers: [] });
    if (sub === "mission-context") {
      const snapshot = (deps.changes ?? getSharedSwChangeReader()).read(project.path, changeId);
      const text = specs.read(project.path, changeId).value;
      // A run of this server that ended early left its reason only in its own folder.
      const change = snapshot.change;
      const runs = swRunFolder(dataDir(), project.id, changeId);
      const quiet = !change || writing(project.path, changeId);
      // What failed after an early answer says it itself; else why the last run ended.
      const late = quiet ? null : swLateChangeNote(runs, change);
      const failed = quiet || late ? null : swStandingRunFailure(runs, change);
      // While it stands on a stop a new loop would only stop again.
      // Where the page offers Resume, that button is the way on; no terminal command is named beside it.
      const byHand = failed && change && change.next_step !== "stop" && !swOfferedActions(change).swResume;
      const lastRun = late ?? (byHand ? `${failed}\n${swRunAgain(changeId)}` : failed);
      const stopping = change ? stops.read(project.path ?? "", change, swNewestRun(runs)) : null;
      const context = buildSwMissionContext(changeId, snapshot, { available: Boolean(text?.body), error: text?.error }, stopping ?? lastRun);
      if (text === null) context.record.pending = true;
      return c.json({ status: "ok", context });
    }
    if (sub === `mission-context/documents/${SW_SPEC_DOCUMENT_ID}`) {
      const read = specs.read(project.path, changeId);
      const { body, error } = read.value ?? (await read.done);
      return body === null
        ? c.json({ status: "unavailable", reason: error ?? "no_document" })
        : c.json({ status: "ok", document: { title: `${changeId}.md`, body } });
    }
    return c.json({ error: "Not available for a Shipwright 2.0 change" }, 404);
  };

  app.use("/api/external/tasks/:id", handle);
  app.use("/api/external/tasks/:id/*", handle);
  // "New change": the one write a 2.0 project has here; it is not a task route.
  const { getProjectById, spawn, startRun, refresher, changes } = deps;
  const markUnread = (projectId: string, changeId: string) => void unread.set(`${projectId}:${changeId}`, Date.now() + SW_UNREAD_MS);
  // What a page shows, held: "Resume" is judged on it without waiting for `sw`.
  const known = (projectPath: string, changeId: string, fromInbox: boolean) =>
    swKnownChange(deps.status ?? getSharedSwStatusReader(), deps.changes ?? getSharedSwChangeReader(), projectPath, changeId, fromInbox);
  app.route("/", createSwStartRouter({ known, busy: deps.busy, getProjectById, hasEntry: deps.hasEntry, dataDir: deps.dataDir, stops, spawn, startRun, refresher, changes, drafts: deps.drafts, operatorGuard: deps.operatorGuard, unread: markUnread }));
  return app;
}
