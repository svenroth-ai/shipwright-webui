/*
 * external/sw-task/routes.ts — the task page of a Shipwright 2.0 change.
 *
 * A change is not a stored task: its id is `sw:<project>:<change>`. This router
 * is mounted BEFORE the task routers and answers every such id; all other ids
 * pass through untouched. Reading works from the project snapshot, the change
 * export and the document command; every writing method is refused, so no
 * route that launches, forks, moves or deletes ever sees such an id.
 */

import { Hono, type Context, type Next } from "hono";

import { isSwProject, readSwSnapshot, swTaskCards, type SwTaskCard } from "../../core/sw-board.js";
import { getSharedSwChangeReader, type SwChangeReader } from "../../core/sw-change-reader.js";
import { getSharedSwDocuments, type SwDocuments } from "../../core/sw-documents.js";
import { buildSwMissionContext, SW_SPEC_DOCUMENT_ID } from "../../core/sw-mission.js";
import { getSharedSwStatusReader, type SwStatusReader } from "../../core/sw-status-reader.js";
import { hasSwEntry } from "../../core/shipwright-version.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";

export const SW_READ_ONLY_REASON =
  "This is a Shipwright 2.0 change. The WebUI only shows it; work on it with the sw command in its project.";

export interface SwTaskRouterDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  status?: SwStatusReader;
  changes?: SwChangeReader;
  documents?: SwDocuments;
  hasEntry?: (projectPath: string) => boolean;
}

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
  const documents = (): SwDocuments => deps.documents ?? getSharedSwDocuments();

  /** The change as its board card, from the shared project snapshot; a change the snapshot does not list is unknown. */
  const bind = (taskId: string): Bound | null => {
    const parsed = parseSwTaskId(taskId);
    const project = parsed ? deps.getProjectById?.(parsed.projectId) : undefined;
    if (!parsed || !project?.path || !isSwProject(project)) return null;
    const snapshot = readSwSnapshot(project, deps.status ?? getSharedSwStatusReader(), hasEntry);
    const card = swTaskCards(project, snapshot).find((c) => c.taskId === taskId);
    if (card) return { project, changeId: parsed.changeId, task: card };
    if (snapshot.status || snapshot.error) return null;
    // The first read of the project is still running: the page opens and fills in later.
    const waiting: SwTaskCard = {
      ...swTaskCards(project, snapshot)[0],
      taskId,
      title: parsed.changeId,
      readOnlyNote: undefined,
    };
    return { project, changeId: parsed.changeId, task: waiting };
  };

  /** This change's text, null when the catalogue has none, or why the command failed; the catalogue is shared. */
  const spec = async (path: string, changeId: string): Promise<{ body: string | null; error?: string }> => {
    try {
      return { body: await documents().text(path, `change:${changeId}`) };
    } catch (err) {
      return { body: null, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
    }
  };
  // The first catalogue read takes seconds; the view must not wait for it. Null: not known yet.
  const specSoon = (path: string, changeId: string) =>
    Promise.race([
      spec(path, changeId),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 150).unref()),
    ]);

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
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      return c.json({ error: SW_READ_ONLY_REASON, code: "sw_read_only" }, 409);
    }
    const bound = bind(id);
    if (!bound) return c.json({ error: "Task not found" }, 404);
    const { project, changeId, task } = bound;

    if (sub === "") return c.json({ task });
    if (sub === "transcript") return c.json({ status: "missing", task });
    if (sub === "session-info") return c.json({ status: "missing" });
    if (sub === "answers") return c.json({ answers: [] });
    if (sub === "mission-context") {
      const snapshot = (deps.changes ?? getSharedSwChangeReader()).read(project.path, changeId);
      const soon = await specSoon(project.path, changeId);
      const context = buildSwMissionContext(changeId, snapshot, { available: Boolean(soon?.body), error: soon?.error });
      if (soon === null) context.record.pending = true;
      return c.json({ status: "ok", context });
    }
    if (sub === `mission-context/documents/${SW_SPEC_DOCUMENT_ID}`) {
      const { body, error } = await spec(project.path, changeId);
      return body === null
        ? c.json({ status: "unavailable", reason: error ?? "no_document" })
        : c.json({ status: "ok", document: { title: `${changeId}.md`, body } });
    }
    return c.json({ error: "Not available for a Shipwright 2.0 change" }, 404);
  };

  app.use("/api/external/tasks/:id", handle);
  app.use("/api/external/tasks/:id/*", handle);
  return app;
}
