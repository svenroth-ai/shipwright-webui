/*
 * chat-older-route.ts — POST /api/chat/:taskId/older: the next older section of the earlier conversation (FR-01.86).
 *
 * A read route: it only reads the session file (DO-NOT #1) and never starts a Claude process. It sits behind the
 * `/api/chat/*` guard, which checks the origin and the chat setting only, so the task checks are made here. A POST,
 * because a same-origin POST always carries `Origin`, also on a phone over plain http. The session id comes from
 * the task, never from the request. A closed task may be read.
 *
 * Body `{ before, token }`; answer `{ items, before }` with `before` null or smaller than the one asked for.
 * 409 `history_changed` when the token differs, `before` lies past the end or does not stand on a line start.
 */
import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { chatIneligibility, upgradeRefusal } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import { HISTORY_TAIL_BYTES, HISTORY_TIMEOUT_MS } from "./chat-history-load.js";
import { historySection, type HistorySection } from "./chat-history-page.js";
import { historyToken, rangeReaderOf } from "./chat-history-window.js";
import { commitHistoryPictures } from "./chat-picture-resolve.js";
import { taskOverridesToTerminal } from "./task-view.js";

export type OlderRouteDeps = Pick<ChatDeps, "getTask" | "refreshTask" | "folderTrust" | "classifyAssistant" | "findSession" | "readTail" | "historyTimeoutMs" | "historyWindowBytes" | "now" | "picturesDir">;

/** The most windows one request walks back through when they hold nothing to show. */
export const MAX_EMPTY_WINDOWS = 4;
const MAX_BODY_BYTES = 1024;
const REFUSAL_STATUS: Record<string, ContentfulStatusCode> = { task_not_found: 404, task_cwd_unresolvable: 404, folder_not_trusted: 403 };

type Answer = { status: 200; section: HistorySection } | { status: 404 | 409 | 500 | 503; error: string };

function parseBody(raw: string): { before: number; token: string } | null {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null) return null;
  const { before, token } = body as Record<string, unknown>;
  if (typeof before !== "number" || !Number.isSafeInteger(before) || before <= 0) return null;
  if (typeof token !== "string" || token === "" || token.length > 64) return null;
  return { before, token };
}

async function readOlder(deps: OlderRouteDeps, sessionUuid: string, ask: { before: number; token: string }, deadline: number): Promise<Answer> {
  const loc = await deps.findSession(sessionUuid);
  if (!loc?.path) return { status: 404, error: "history_missing" };
  const read = rangeReaderOf(deps, loc.path);
  if ((await historyToken(read)) !== ask.token) return { status: 409, error: "history_changed" };
  const edge = await read(ask.before - 1, ask.before);
  if (ask.before > edge.size || edge.bytes[0] !== 0x0a) return { status: 409, error: "history_changed" };
  const windowBytes = deps.historyWindowBytes ?? HISTORY_TAIL_BYTES;
  let cursor = ask.before;
  for (let walked = 1; ; walked++) {
    const section = await historySection(read, { anchorEnd: cursor, end: cursor, windowBytes, now: deps.now() });
    if (section.items.length > 0 || section.before === null || walked >= MAX_EMPTY_WINDOWS || deps.now() >= deadline) return { status: 200, section };
    cursor = section.before;
  }
}

/** The whole request: task checks, body and read. `deadline` (by `deps.now()`) is where walking back stops. */
async function handle(deps: OlderRouteDeps, c: Context, deadline: number): Promise<Response> {
  const taskId = c.req.param("taskId") ?? "";
  const refusal = upgradeRefusal(deps, taskId);
  if (refusal) return c.json({ error: refusal.code }, REFUSAL_STATUS[refusal.code] ?? 403);
  const task = (await deps.refreshTask?.(taskId).catch(() => undefined)) ?? deps.getTask(taskId);
  if (!task) return c.json({ error: "task_not_found" }, 404);
  if (taskOverridesToTerminal(task)) return c.json({ error: "task_view_terminal" }, 409);
  const ineligible = chatIneligibility(task, deps.classifyAssistant);
  if (ineligible) return c.json({ error: ineligible.code }, 409);
  const len = Number.parseInt(c.req.header("content-length") ?? "", 10);
  if (!Number.isFinite(len) || len <= 0) return c.json({ error: "content_length_required" }, 411);
  if (len > MAX_BODY_BYTES) return c.json({ error: "body_too_large" }, 413);
  const ask = parseBody(await c.req.text().catch(() => ""));
  if (!ask) return c.json({ error: "invalid_body", detail: "send { before: positive integer, token: string }" }, 400);
  let answer: Answer;
  try {
    answer = await readOlder(deps, task.sessionUuid, ask, deadline);
  } catch (err) {
    answer = (err as NodeJS.ErrnoException)?.code === "ENOENT" ? { status: 404, error: "history_missing" } : { status: 500, error: "history_failed" };
  }
  if (answer.status !== 200) return c.json({ error: answer.error }, answer.status);
  const { pictures, ...section } = answer.section; // raw paths and image data stay here
  const limitMs = deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS;
  await commitHistoryPictures(deps, taskId, task.sessionUuid, section.items, pictures, Math.max(limitMs * 0.1, deadline - deps.now()));
  return c.json(section);
}

export function mountOlderRoute(app: Hono, deps: OlderRouteDeps, prefix = "/api/chat"): void {
  app.post(prefix + "/:taskId/older", async (c: Context) => {
    const limitMs = deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS;
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<Response>((resolve) => { timer = setTimeout(() => resolve(c.json({ error: "history_timeout" }, 503)), limitMs); });
    try {
      // One limit from here on. Walking stops a little before it, so what was found is still answered.
      return await Promise.race([handle(deps, c, deps.now() + limitMs * 0.8), limit]);
    } finally {
      clearTimeout(timer);
    }
  });
}
