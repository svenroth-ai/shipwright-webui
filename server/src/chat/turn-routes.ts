/*
 * turn-routes.ts — the server's side of the turn port: the runner program of a `sw loop` (turn-runner-main.mjs)
 * has one step run in the chat engine and reads its lines back (turn-wire.ts).
 *
 *   POST /api/internal/sw-turns/:changeId                  the request; answers JSON lines until the outcome
 *   POST /api/internal/sw-turns/:changeId/:turnId/input    {id, payload}
 *   POST /api/internal/sw-turns/:changeId/:turnId/stop
 *
 * Every call needs the loop's secret (core/sw-turn-grants.ts), from this machine and from no browser page. The step
 * runs only in the working copy the loop was started in. A caller that goes away stops the step, and so does the end
 * of the loop's run (the grant's end).
 */
import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";

import { sharedSwRunningTurns, type SwRunningTurns } from "../core/sw-stop-now.js";
import { sameFolder, type SwTurnGrant, type SwTurnGrants } from "../core/sw-turn-grants.js";
import type { ChatManager } from "./chat-manager.js";
import { ChatRefusal } from "./chat-types.js";
import type { ModelCapabilities } from "./turn-model-watch.js";
import { coreModelName } from "./turn-model.js";
import type { TurnHandle, TurnOptions } from "./turn-runner.js";
import { outcomeLine, outputLine, parseTurnRequest } from "./turn-wire.js";

export const SW_TURN_SECRET_HEADER = "x-sw-turn-secret";
export const SW_TURN_BODY_BYTES = 5 * 1024 * 1024;
const GRANT_CHECK_MS = 500;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export interface TurnRouteDeps {
  grants: Pick<SwTurnGrants, "verify" | "alive">;
  manager: Pick<ChatManager, "runStep" | "stepModelOf">;
  options?: TurnOptions;
  /** What the core in this grant's working copy takes of a step's models (core/sw-capabilities.ts). */
  modelCapabilities?(grant: SwTurnGrant): Promise<ModelCapabilities | null>;
  /** What is known of it without waiting; null: nothing yet. */
  knownModelCapabilities?(grant: SwTurnGrant): ModelCapabilities | null;
  /** Starts reading whether that core takes a step ended at once (core/sw-stop-now.ts); the answer never waits. */
  canStopNow?(grant: SwTurnGrant): () => boolean;
  turns?: SwRunningTurns;
}

function fromThisMachine(c: Context): boolean {
  const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string; localAddress?: string } } } | undefined)?.incoming?.socket;
  const remote = socket?.remoteAddress;
  return remote !== undefined && (LOOPBACK.has(remote) || remote === socket?.localAddress);
}

export function createSwTurnRoutes(deps: TurnRouteDeps): Hono {
  const app = new Hono();
  const running = new Map<string, { handle: TurnHandle; grant: SwTurnGrant }>();
  const limit = bodyLimit({ maxSize: SW_TURN_BODY_BYTES, onError: (c) => c.json({ error: "the request is too large" }, 413) });

  const admit = (c: Context): SwTurnGrant | Response => {
    if (c.req.header("origin") !== undefined || !fromThisMachine(c)) return c.json({ error: "not for this caller" }, 403);
    // One answer for a missing, wrong, ended and another change's secret.
    return deps.grants.verify(c.req.param("changeId") ?? "", c.req.header(SW_TURN_SECRET_HEADER)) ?? c.json({ error: "no valid secret for this change" }, 401);
  };

  // Before a byte of the body is read: the limit reads a chunked body to its end.
  app.use("/api/internal/sw-turns/:changeId/*", async (c, next) => {
    const grant = admit(c);
    return grant instanceof Response ? grant : limit(c, next);
  });

  app.post("/api/internal/sw-turns/:changeId", async (c) => {
    const grant = admit(c);
    if (grant instanceof Response) return grant;
    const request = parseTurnRequest(await c.req.json().catch(() => null));
    if (typeof request === "string") return c.json({ error: request }, 400);
    if (!sameFolder(request.folder, grant.worktree)) return c.json({ error: "the folder is not the working copy of this change" }, 403);
    // The client starts in the grant's own folder, and the author change is the server's to name.
    request.folder = grant.worktree;
    request.env = { ...request.env, SW_AUTHOR_CHANGE: grant.changeId };
    // The model is the chat's, as everywhere in the WebUI; none: the client's own default. The core's is not used.
    request.model = await deps.manager.stepModelOf(grant.taskId);
    // Taken before the read starts, so that it is what was known when the step began.
    const knownModelCapabilities = deps.knownModelCapabilities?.(grant) ?? null;
    const modelCapabilities = deps.modelCapabilities?.(grant);

    const encoder = new TextEncoder();
    let out: ReadableStreamDefaultController<Uint8Array> | null = null;
    const send = (line: Record<string, unknown>): void => {
      try { out?.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { out = null; } // the reader is gone
    };
    const body = new ReadableStream<Uint8Array>({ start(controller) { out = controller; }, cancel() { out = null; void handle.stop(); } });
    let handle: TurnHandle;
    try {
      handle = deps.manager.runStep(grant.taskId, request, {
        ...deps.options,
        ...(modelCapabilities ? { modelCapabilities, knownModelCapabilities } : {}),
        // From the client's reader itself: a promise would let later lines overtake it.
        onStarted: (session, model) => send({ type: "started", session, model: coreModelName(model) }),
        onOutput: (output) => send(outputLine(output)),
        onTaken: (id) => send({ type: "taken", id }),
        // For the runner program only (turn-runner-main.mjs).
        onModels: (models, line) => send({ type: "model", models, line }),
      });
    } catch (err) {
      if (err instanceof ChatRefusal) return c.json({ error: err.message }, 409);
      return c.json({ error: "the step could not be started" }, 500);
    }
    const turnId = randomUUID();
    running.set(turnId, { handle, grant });
    const over = (deps.turns ?? sharedSwRunningTurns).begin(grant.taskId, deps.canStopNow?.(grant));
    const watch = setInterval(() => { if (!deps.grants.alive(grant)) void handle.stop("the run of the loop ended"); }, GRANT_CHECK_MS);
    watch.unref?.();
    void handle.done.then((outcome) => {
      clearInterval(watch);
      running.delete(turnId);
      over();
      send(outcomeLine(outcome));
      try { out?.close(); } catch { /* cancelled */ }
    });
    return new Response(body, { headers: { "content-type": "application/x-ndjson", "x-sw-turn-id": turnId, "cache-control": "no-store" } });
  });

  const owned = (c: Context): TurnHandle | Response => {
    const grant = admit(c);
    if (grant instanceof Response) return grant;
    const turn = running.get(c.req.param("turnId") ?? "");
    return turn && turn.grant === grant ? turn.handle : c.json({ error: "no such step" }, 404);
  };

  app.post("/api/internal/sw-turns/:changeId/:turnId/input", async (c) => {
    const handle = owned(c);
    if (handle instanceof Response) return handle;
    const body = (await c.req.json().catch(() => null)) as { id?: unknown; payload?: unknown } | null;
    if (typeof body?.id !== "string" || !body.id || typeof body.payload !== "string") return c.json({ error: "an input is {id, payload}" }, 400);
    return c.json({ accepted: handle.say(body.id, body.payload) });
  });

  app.post("/api/internal/sw-turns/:changeId/:turnId/stop", async (c) => {
    const handle = owned(c);
    if (handle instanceof Response) return handle;
    await handle.stop();
    return c.json({ stopped: true });
  });

  return app;
}
