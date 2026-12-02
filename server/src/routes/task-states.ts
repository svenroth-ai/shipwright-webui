/*
 * Task-state list routes (Settings → Task states).
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 *   GET /api/task-states  → { data: TaskStateDef[] }  (builtins first, then custom)
 *   PUT /api/task-states  body { states: TaskStateDef[] } → replaces the CUSTOM list
 *
 * Mounted from routes/settings.ts (it IS a setting) so index.ts — a
 * grandfathered bloat file — needs no wiring change. Builtins in a PUT body are
 * ignored by design: the client sends only its custom list.
 */
import { Hono } from "hono";

import { getDefaultTaskStatesStore, type TaskStatesApi } from "../core/task-states-store.js";

export function createTaskStatesRoutes(store?: TaskStatesApi): Hono {
  const app = new Hono();
  const states = () => store ?? getDefaultTaskStatesStore();

  app.get("/api/task-states", (c) => c.json({ data: states().list() }));

  app.put("/api/task-states", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ error: "invalid_body", detail: "expected { states: [...] }" }, 400);
    }
    const custom = (body as { states?: unknown }).states;
    const res = await states().replaceCustom(
      Array.isArray(custom) ? custom.filter((s) => !(s as { builtin?: unknown })?.builtin) : custom,
    );
    if (!res.ok) {
      if (res.error === "locked") return c.json({ error: "task_states_locked" }, 409);
      return c.json({ error: "invalid_task_states", detail: res.error }, 400);
    }
    return c.json({ data: res.states });
  });

  return app;
}
