/*
 * chat-older-route.ts — POST /api/chat/:taskId/older: the next older section of the earlier conversation (FR-01.86).
 *
 * A read route: it only reads the session file (DO-NOT #1) and never starts a Claude process. It sits behind the
 * `/api/chat/*` guard, which checks the origin and the chat setting only (a change of a 2.0 project passes in terminal
 * view too), so the task checks are made here. A POST,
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
import type { OlderAnswer } from "./chat-driver.js";
import { conversationIdOf } from "./chat-driver.js";
import { driverFor } from "./chat-drivers.js";
import { ChatRefusal } from "./chat-types.js";
import { HISTORY_TIMEOUT_MS } from "./chat-history-load.js";
import { commitHistoryPictures } from "./chat-picture-resolve.js";
import { taskOverridesToTerminal } from "./task-view.js";

export type OlderRouteDeps = Pick<ChatDeps, "getTask" | "refreshTask" | "folderTrust" | "classifyAssistant" | "findSession" | "readTail" | "historyTimeoutMs" | "historyWindowBytes" | "now" | "picturesDir">;

export { MAX_EMPTY_WINDOWS } from "./chat-history-older.js";
const MAX_BODY_BYTES = 1024;
const REFUSAL_STATUS: Record<string, ContentfulStatusCode> = { task_not_found: 404, task_cwd_unresolvable: 404, folder_not_trusted: 403 };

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
  let answer: OlderAnswer;
  let conversationId = "";
  try {
    const driver = driverFor(task);
    const id = conversationIdOf(driver, task);
    if (id === undefined) return c.json({ error: "history_missing" }, 404);
    conversationId = id;
    answer = await driver.olderPage(deps, conversationId, ask, deadline);
  } catch (err) {
    if (err instanceof ChatRefusal) return c.json({ error: err.code }, REFUSAL_STATUS[err.code] ?? 409);
    answer = (err as NodeJS.ErrnoException)?.code === "ENOENT" ? { status: 404, error: "history_missing" } : { status: 500, error: "history_failed" };
  }
  if (answer.status !== 200) return c.json({ error: answer.error }, answer.status);
  const { pictures, ...section } = answer.section; // raw paths and image data stay here
  const limitMs = deps.historyTimeoutMs ?? HISTORY_TIMEOUT_MS;
  await commitHistoryPictures(deps, taskId, conversationId, section.items, pictures, Math.max(limitMs * 0.1, deadline - deps.now()));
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
